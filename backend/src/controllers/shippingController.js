/**
 * Shipping through Shiprocket: the admin's shipment actions, the tracking webhook, and the
 * delivery check shoppers use at checkout and on product pages.
 *
 * Admin panel (admin and staff, as for the rest of order handling; utils/shipments.js does the work):
 *   GET  /api/shipping/status                        { configured, webhookConfigured, autoCreate }
 *   POST /api/shipping/orders/:id/shipment           create (or resume creating) the Shiprocket
 *        order; 201 { order, couriers, defaultCourierId, couriersError }
 *   GET  /api/shipping/orders/:id/couriers           { couriers, defaultCourierId }
 *   POST /api/shipping/orders/:id/shipment/continue  { courierId? } book the courier (or resume),
 *        pickup, label, manifest; 200 { order }
 *   POST /api/shipping/orders/:id/shipment/refresh   latest tracking; 200 { order, message }
 *   POST /api/shipping/orders/:id/shipment/cancel    cancel the shipment (not the order) before pickup
 *   POST /api/shipping/sync                          refresh up to 20 moving shipments
 *   A failing Shiprocket step answers its error's status (502/503/504 for Shiprocket faults, 422
 *   for a refusal, 409 for a state that does not allow it) with { message, order }: the order
 *   carries shipment.lastError and shipment.step, so the panel offers Resume.
 *
 * Webhook (Shiprocket):
 *   POST /api/shipping/webhook  JSON tracking update, with the token configured in Shiprocket in
 *   the x-api-key header (or Authorization, if chosen there), compared in constant time with
 *   SHIPROCKET_WEBHOOK_TOKEN. 401 without it, 404 while no token is set on the server. Every
 *   accepted update answers 200, also for an AWB the shop does not know (Shiprocket's test sends
 *   AWB 123456), which is logged as a warning with only its last 4 characters. Shiprocket never
 *   retries a webhook and does not read the answer: "Refresh tracking" and /sync catch up.
 *
 * Shoppers:
 *   POST /api/shipping/serviceability  { pincode, items?: [{ product, quantity }] }
 *   200 { success, data: utils/deliveryCheck.js checkDelivery() }, rate limited per client.
 */
const crypto = require('crypto');
const Order = require('../models/Order');
const Settings = require('../models/Settings');
const logger = require('../utils/logger');
const { isShiprocketConfigured, isWebhookConfigured, getShiprocketConfig } = require('../utils/shiprocket');
const { checkDelivery } = require('../utils/deliveryCheck');
const shipments = require('../utils/shipments');

/** Answers a failed shipment action with its message and the order as it now is. */
const answerFailure = async (res, next, error, orderId) => {
  if (!error.status) return next(error);
  const order = orderId ? await Order.findById(orderId).catch(() => null) : null;
  return res.status(error.status).json({ success: false, message: error.message, ...(order ? { data: { order } } : {}) });
};

// @route GET /api/shipping/status
const getShippingStatus = async (req, res, next) => {
  try {
    const settings = await Settings.findOne().select('shipping.autoCreateShipment').lean();
    res.json({
      success: true,
      data: {
        configured: isShiprocketConfigured(),
        webhookConfigured: isWebhookConfigured(),
        autoCreate: settings?.shipping?.autoCreateShipment === true,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @route POST /api/shipping/orders/:id/shipment
const createShipment = async (req, res, next) => {
  try {
    const order = await shipments.startShipment(req.params.id);
    let couriers = null;
    let defaultCourierId = null;
    let couriersError = null;
    if (order.shipment?.step === 'created') {
      try {
        ({ couriers, defaultCourierId } = await shipments.courierOptions(order));
      } catch (error) {
        if (!error.status) throw error;
        couriersError = error.message;
      }
    }
    logger.info(`Shiprocket order for ${order.orderNumber} created by ${req.user.role} ${req.user._id}`);
    res.status(201).json({ success: true, data: { order, couriers, defaultCourierId, couriersError } });
  } catch (error) {
    await answerFailure(res, next, error, req.params.id);
  }
};

// @route GET /api/shipping/orders/:id/couriers
const listCouriers = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
    const options = await shipments.courierOptions(order);
    res.json({ success: true, data: options });
  } catch (error) {
    await answerFailure(res, next, error);
  }
};

// @route POST /api/shipping/orders/:id/shipment/continue
const continueShipment = async (req, res, next) => {
  try {
    const order = await shipments.continueShipment(req.params.id, { courierId: req.body.courierId });
    logger.info(`Shipment for ${order.orderNumber} advanced to ${order.shipment?.step} by ${req.user.role} ${req.user._id}`);
    res.json({ success: true, data: { order } });
  } catch (error) {
    await answerFailure(res, next, error, req.params.id);
  }
};

// @route POST /api/shipping/orders/:id/shipment/refresh
const refreshShipment = async (req, res, next) => {
  try {
    const { order, message } = await shipments.refreshTracking(req.params.id);
    res.json({ success: true, message: message || 'Tracking updated', data: { order } });
  } catch (error) {
    await answerFailure(res, next, error, req.params.id);
  }
};

// @route POST /api/shipping/orders/:id/shipment/cancel
const cancelShipment = async (req, res, next) => {
  try {
    const order = await shipments.cancelShipment(req.params.id);
    logger.info(`Shipment for ${order.orderNumber} cancelled by ${req.user.role} ${req.user._id}`);
    res.json({ success: true, message: 'The shipment was cancelled', data: { order } });
  } catch (error) {
    await answerFailure(res, next, error, req.params.id);
  }
};

// @route POST /api/shipping/sync
const syncShipments = async (req, res, next) => {
  try {
    const result = await shipments.syncActiveShipments();
    res.json({ success: true, data: result });
  } catch (error) {
    await answerFailure(res, next, error);
  }
};

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest();

/** Constant-time comparison of the presented webhook token with the configured one. */
const webhookTokenMatches = (presented, expected) => {
  if (typeof presented !== 'string' || !presented || !expected) return false;
  const token = presented.startsWith('Bearer ') ? presented.slice('Bearer '.length) : presented;
  // Digests have one length, so timingSafeEqual never sees two lengths and leaks nothing about them
  return crypto.timingSafeEqual(sha256(token), sha256(expected));
};

// @route POST /api/shipping/webhook
const handleWebhook = async (req, res, next) => {
  try {
    if (!isWebhookConfigured()) {
      logger.warn('Shiprocket webhook received, but SHIPROCKET_WEBHOOK_TOKEN is not set (or shorter than 24 characters)');
      // 404, as for a route that does not exist: nothing is listening until the token is set
      return res.status(404).json({ success: false, message: 'Webhook not configured' });
    }
    const presented = req.get('x-api-key') ?? req.get('authorization');
    if (!webhookTokenMatches(presented, getShiprocketConfig().webhookToken)) {
      logger.warn('Shiprocket webhook refused: missing or wrong token');
      return res.status(401).json({ success: false, message: 'Unauthorized' });
    }
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ success: false, message: 'Invalid webhook body' });
    }
    const update = shipments.updateFromWebhook(body);
    // Returns (reverse pickups) are not used by the shop: nothing to apply
    if (!update.awb || Number(body.is_return) === 1) return res.json({ success: true, ignored: true });

    const order = await Order.findOne({ 'shipment.awb': update.awb }).select('_id').lean();
    if (!order) {
      logger.warn(`Shiprocket webhook for an unknown AWB (ending ${update.awb.slice(-4)}) ignored`);
      return res.json({ success: true, ignored: true });
    }
    await shipments.applyTrackingUpdate(order._id, update);
    return res.json({ success: true });
  } catch (error) {
    logger.error(`Shiprocket webhook could not be applied: ${error.name}: ${error.message}`);
    return next(error);
  }
};

// @route POST /api/shipping/serviceability
const serviceability = async (req, res, next) => {
  try {
    const lines = (req.body.items || []).map((item) => ({ product: item.product, quantity: item.quantity }));
    const data = await checkDelivery({ pincode: req.body.pincode, lines });
    // Answers change with Settings and couriers; the server caches them, the browser need not
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  webhookTokenMatches,
  getShippingStatus,
  createShipment,
  listCouriers,
  continueShipment,
  refreshShipment,
  cancelShipment,
  syncShipments,
  handleWebhook,
  serviceability,
};
