/**
 * Shipping an order through Shiprocket, and following it until it is delivered.
 *
 * The admin's "Create shipment" is several Shiprocket calls; each step is saved on the order as
 * it succeeds (Order.shipment.step), so a failure between two steps is resumed from where it
 * stopped and no step that costs money or books a courier is repeated:
 *
 *   creating          `reference` (the order id sent to Shiprocket) is saved first. Creating the
 *                     Shiprocket order with the same reference again returns the order Shiprocket
 *                     already has, so a timeout or a retry never makes a second one.
 *   created           Shiprocket order and shipment ids saved. The admin picks a courier.
 *   awb_assigned      courier booked (charges the Shiprocket wallet). Never sent twice: after a
 *                     timeout or "already assigned" the shipment is read back for its AWB.
 *   pickup_requested  pickup booked; the order moves to 'processing'. A repeat is refused by
 *                     Shiprocket ("Already in Pickup Queue"), which counts as done.
 *   label_ready       label PDF link saved.
 *   done              manifest PDF link saved.
 *
 * One admin action at a time per order: a lock (a random owner token in Order.shipmentLockOwner
 * and a 90 s expiry in shipmentLockUntil) is taken in one database operation, so a double click
 * or two admins get "someone is already working on it". It is renewed before every Shiprocket
 * step, every write of the action is conditional on its token, and only its owner releases it,
 * so an action whose lock expired can neither write over nor release another's.
 *
 * Cancelling races: before booking the courier and before booking the pickup the order is read
 * again and must still be shippable (not cancelled or delivered); the write that starts a
 * shipment requires the order not to be cancelled or delivered; and the admin's cancel is
 * conditional on the shipment it read and on no action holding the lock (orderController).
 *
 * Refused: cancelled and delivered orders, online orders whose payment is not confirmed
 * (fulfilmentRefusal, the rule the admin's own status changes follow), and orders already marked
 * shipped by hand.
 *
 * Courier text is never trusted: scan places, notes, labels and failure reasons are stored with
 * long numbers (phone numbers) hidden and capped (freeText), and customers see the shop's own
 * words per status (CUSTOMER_LABEL) and the scan's place, never the courier's activity text.
 *
 * Tracking (webhook and "Refresh tracking") goes through applyTrackingUpdate: it merges the scans
 * into the timeline and moves the order status forward only, along the admin's own transitions
 * (utils/orderStatus.js), from the stage the Shiprocket status code maps to
 * (utils/shipmentStatus.js). Updates can arrive twice and out of order (Shiprocket's webhook
 * guide): a status older than the one stored is not applied, a final status is never replaced
 * by a non-final one, and each write is conditional on the shipment's version, so two updates
 * arriving together cannot overwrite each other. Tracking never changes a payment or a price:
 * a delivered COD order stays unpaid until the cash is confirmed (COD remittance is not part of
 * this integration; the admin marks it by hand).
 */
const crypto = require('crypto');
const Order = require('../models/Order');
const Product = require('../models/Product');
const User = require('../models/User');
const Settings = require('../models/Settings');
const logger = require('./logger');
const sr = require('./shiprocket');
const { roundMoney } = require('./money');
const { packageFor } = require('./shippingPackage');
const { pickDefaultCourier } = require('./deliveryCheck');
const { notifyShipmentProgress } = require('./shippingNotifications');
const { canMoveOrder, fulfilmentRefusal } = require('./orderStatus');
const {
  FINAL_STAGES,
  BEFORE_PICKUP_STAGES,
  ORDER_STATUS_BY_STAGE,
  CUSTOMER_LABEL,
  attentionFor,
  stageOf,
  tidyLabel,
} = require('./shipmentStatus');

const LOCK_MS = 90 * 1000;
const MAX_TIMELINE = 60;
const SYNC_BATCH = 20;
/** Stages still moving: "Refresh all" asks Shiprocket about these. */
const MOVING_STAGES = ['booked', 'pickup_problem', 'cancel_requested', 'picked_up', 'in_transit', 'out_for_delivery', 'undelivered', 'rto', 'problem'];

const httpError = (status, message) => Object.assign(new Error(message), { status });

// ---------- Dates (Shiprocket sends India time without an offset) ----------

const MONTHS = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };

const validDate = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
};

/**
 * A Shiprocket date as a Date: "2026-09-07 15:49:41" and "2026-09-07" (IST), the webhook's
 * current_timestamp "09 09 2026 16:13:13" (IST), and serviceability's "Jul 01, 2024".
 * @returns {Date|null}
 */
const parseShiprocketDate = (value) => {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  let m = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return validDate(`${m[1]}-${m[2]}-${m[3]}T${m[4] || '00'}:${m[5] || '00'}:${m[6] || '00'}+05:30`);
  m = text.match(/^(\d{2}) (\d{2}) (\d{4}) (\d{2}):(\d{2}):(\d{2})$/);
  if (m) return validDate(`${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:${m[6]}+05:30`);
  m = text.match(/^([A-Za-z]{3})[a-z]* (\d{1,2}),? (\d{4})$/);
  if (m && MONTHS[m[1].toLowerCase()]) return validDate(`${m[3]}-${MONTHS[m[1].toLowerCase()]}-${m[2].padStart(2, '0')}T00:00:00+05:30`);
  return null;
};

/** "2026-12-25 14:30" in India time, as Shiprocket wants order dates. */
const istDateTime = (date) => new Date(date.getTime() + 330 * 60 * 1000).toISOString().slice(0, 16).replace('T', ' ');

// ---------- Views ----------

const SHIPROCKET_TRACKING = 'https://shiprocket.co/tracking/';
const defaultTrackUrl = (awb) => `${SHIPROCKET_TRACKING}${encodeURIComponent(awb)}`;

/** A tracking link Shiprocket gave, kept only when it is an https link on Shiprocket's own site. */
const safeTrackUrl = (value, awb) => {
  if (typeof value === 'string') {
    try {
      const url = new URL(value.replace(/([^:]\/)\/+/g, '$1'));
      if (url.protocol === 'https:' && /(^|\.)shiprocket\.(co|in)$/.test(url.hostname)) return url.toString();
    } catch {
      // not a URL: use the standard one
    }
  }
  return defaultTrackUrl(awb);
};

const hasActiveShipment = (order) => Boolean(order?.shipment && order.shipment.status !== 'cancelled');

/**
 * What a customer sees of the delivery: courier, AWB, tracking link, expected date and the
 * scans (status and place only). Never the label, the manifest, Shiprocket ids or admin notes.
 * A shipment entered by hand (trackingNumber without Shiprocket) shows its courier and number.
 * @returns {null | { courierName: string|null, awb: string, trackUrl: string|null, expectedDelivery: Date|null,
 *   status: string|null, statusLabel: string|null, deliveredAt: Date|null, events: Array<{ label: string, location: string, at: Date }> }}
 */
const customerTracking = (order) => {
  const s = order.shipment;
  if (s && s.status !== 'cancelled' && s.awb) {
    return {
      courierName: s.courierName || order.courier || null,
      awb: s.awb,
      trackUrl: s.trackUrl || defaultTrackUrl(s.awb),
      expectedDelivery: s.etd || order.estimatedDelivery || null,
      status: s.status,
      statusLabel: CUSTOMER_LABEL[s.status] || null,
      deliveredAt: order.deliveredAt || null,
      // The shop's own words per status and the scan's place (masked again, for older records):
      // never the courier's activity text, which can name or number the delivery agent
      events: [...(s.timeline || [])]
        .reverse()
        .map(({ code, location, at }) => ({ label: CUSTOMER_LABEL[stageOf(code)] || 'Update', location: freeText(location, 120), at })),
    };
  }
  if (order.trackingNumber) {
    return {
      courierName: order.courier || null,
      awb: order.trackingNumber,
      trackUrl: null,
      expectedDelivery: order.estimatedDelivery || null,
      status: null,
      statusLabel: null,
      deliveredAt: order.deliveredAt || null,
      events: [],
    };
  }
  return null;
};

/** An order as its customer may see it: the shipment replaced by its tracking summary. */
const toCustomerOrder = (order) => {
  const plain = typeof order.toObject === 'function' ? order.toObject() : { ...order };
  const tracking = customerTracking(plain);
  delete plain.shipment;
  delete plain.shipmentLockUntil;
  delete plain.shipmentLockOwner;
  return { ...plain, tracking };
};

// ---------- Saving (only by the holder of the shipment lock) ----------

const prefixed = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined).map(([key, value]) => [`shipment.${key}`, value]));

const LOCK_LOST = 'Another action took over this shipment (or it changed meanwhile). Reload the order to see where it stands.';

/**
 * Saves shipment fields (and optional order fields), clearing the last error. Written only while
 * `lock` is still this action's: when the lock expired and another action took it, nothing is
 * written and a 409 stops this action before its next step.
 * @param {{ token: string }} lock from withShipmentLock
 */
const saveShipment = async (orderId, lock, fields, { order = {}, unsetOrder = [], push } = {}) => {
  const saved = await Order.findOneAndUpdate(
    { _id: orderId, shipmentLockOwner: lock.token },
    {
      $set: { ...prefixed(fields), ...order },
      $unset: { 'shipment.lastError': 1, ...Object.fromEntries(unsetOrder.map((k) => [k, 1])) },
      $inc: { 'shipment.version': 1 },
      ...(push ? { $push: { 'shipment.timeline': push } } : {}),
    },
    { returnDocument: 'after' }
  );
  if (!saved) throw httpError(409, LOCK_LOST);
  return saved;
};

const recordError = (orderId, lock, step, error) =>
  Order.updateOne(
    { _id: orderId, shipmentLockOwner: lock.token },
    { $set: { 'shipment.lastError': { step, message: String(error?.message || 'Something went wrong').slice(0, 300), at: new Date() } } }
  ).catch((saveError) => logger.error(`Shipment error for an order could not be saved: ${saveError.message}`));

const lockFree = (now) => ({ $or: [{ shipmentLockUntil: { $exists: false } }, { shipmentLockUntil: null }, { shipmentLockUntil: { $lt: now } }] });

/**
 * Runs `task` holding the order's shipment lock, so one Shiprocket action runs at a time.
 *
 * The lock is a random owner token and an expiry (LOCK_MS), taken in one conditional write. The
 * task renews it before each Shiprocket step (lock.renew()), every write of the task is
 * conditional on the token (saveShipment), and it is released only by its owner: an action whose
 * lock expired and was taken by another cannot write over it or release it.
 * @param {(order: object, lock: { token: string, renew: () => Promise<object> }) => Promise<any>} task
 * @returns {Promise<any>} what `task` returns
 */
const withShipmentLock = async (orderId, task) => {
  const token = crypto.randomBytes(16).toString('hex');
  const now = new Date();
  const locked = await Order.findOneAndUpdate(
    { _id: orderId, ...lockFree(now) },
    { $set: { shipmentLockUntil: new Date(now.getTime() + LOCK_MS), shipmentLockOwner: token } },
    { returnDocument: 'after' }
  );
  if (!locked) {
    const exists = await Order.exists({ _id: orderId });
    if (!exists) throw httpError(404, 'Order not found');
    throw httpError(409, 'Someone is already working on this shipment. Wait a moment, then reload the order.');
  }
  const lock = {
    token,
    /** Extends the lock and returns the order as it is now; 409 when the lock is no longer ours. */
    renew: async () => {
      const current = await Order.findOneAndUpdate(
        { _id: orderId, shipmentLockOwner: token },
        { $set: { shipmentLockUntil: new Date(Date.now() + LOCK_MS) } },
        { returnDocument: 'after' }
      );
      if (!current) throw httpError(409, LOCK_LOST);
      return current;
    },
  };
  try {
    return await task(locked, lock);
  } finally {
    await Order.updateOne({ _id: orderId, shipmentLockOwner: token }, { $unset: { shipmentLockUntil: 1, shipmentLockOwner: 1 } }).catch(() => {});
  }
};

/**
 * Moves the order status forward to `target` along the allowed transitions (a delivered parcel
 * on a 'processing' order passes through 'shipped'), in one conditional write.
 * @returns {{ set: object, history: object[], to: string }|null} the update, or null when no move applies
 */
const orderMove = (doc, target, note, now = new Date(), deliveredAt = null) => {
  const order = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  if (!target || order.orderStatus === target) return null;
  const path = target === 'delivered' && order.orderStatus !== 'shipped' ? ['shipped', 'delivered'] : [target];
  let status = order.orderStatus;
  const history = [];
  for (const step of path) {
    if (!canMoveOrder({ ...order, orderStatus: status }, step) || fulfilmentRefusal(order, step)) break;
    history.push({ status: step, timestamp: now, note });
    status = step;
  }
  if (history.length === 0) return null;
  const set = { orderStatus: status };
  if (status === 'delivered') set.deliveredAt = deliveredAt || now;
  return { set, history, to: status };
};

// ---------- Creating a shipment ----------

const ensureConfigured = () => {
  if (!sr.isShiprocketConfigured()) {
    throw new sr.ShiprocketError('Shiprocket is not set up on the server. Add the SHIPROCKET_* settings on Render first (see backend/docs/SHIPROCKET.md).', {
      status: 409,
      code: 'not_configured',
    });
  }
};

/** Why this order cannot be shipped through Shiprocket, or null. */
const shipmentRefusal = (order) => {
  if (order.orderStatus === 'cancelled') return 'This order is cancelled, so it cannot be shipped.';
  if (order.orderStatus === 'delivered') return 'This order is already delivered.';
  const unpaid = fulfilmentRefusal(order, 'processing');
  if (unpaid) return unpaid;
  if (order.orderStatus === 'shipped' && !hasActiveShipment(order)) {
    return 'This order was already marked shipped by hand, so Shiprocket cannot ship it again.';
  }
  return null;
};

/** The 10-digit Indian mobile number Shiprocket wants, from the stored E.164 number. */
const indianMobile = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '');
  if (/^91[6-9]\d{9}$/.test(digits)) return digits.slice(2);
  if (/^0?[6-9]\d{9}$/.test(digits)) return digits.slice(-10);
  return null;
};

const splitName = (fullName) => {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  return { first: parts.shift() || 'Customer', last: parts.join(' ') };
};

/** The customer's email: the account's, else the guest's. */
const customerEmail = async (order) => {
  if (order.guest?.email && !order.user) return order.guest.email;
  if (order.user) {
    const user = await User.findById(order.user).select('email').lean();
    if (user?.email) return user.email;
  }
  return order.guest?.email || '';
};

/** The POST /orders/create/adhoc body for the order (Shiprocket "Create Custom Order"). */
const adhocOrderPayload = async (order, reference) => {
  const config = sr.getShiprocketConfig();
  const address = order.shippingAddress || {};
  const phone = indianMobile(address.phone);
  if (!phone) {
    throw httpError(422, 'Shiprocket needs a 10-digit Indian mobile number for the delivery address. Correct the phone on this order first.');
  }
  const lines = order.items.map((item) => ({ product: item.product, quantity: item.quantity }));
  const [parcel, products, email] = await Promise.all([
    packageFor(lines),
    Product.find({ _id: { $in: lines.map((l) => l.product) } }).select('sku').lean(),
    customerEmail(order),
  ]);
  const skuById = new Map(products.map((p) => [String(p._id), p.sku]));
  const { first, last } = splitName(address.fullName);
  const line1 = String(address.addressLine1 || '').trim().slice(0, 150);
  const line2 = String(address.addressLine2 || '').trim().slice(0, Math.max(0, 189 - line1.length));
  return {
    order_id: reference,
    order_date: istDateTime(new Date(order.createdAt || Date.now())),
    pickup_location: config.pickupLocation,
    ...(config.channelId ? { channel_id: config.channelId } : {}),
    billing_customer_name: first,
    billing_last_name: last,
    billing_address: line1,
    ...(line2 ? { billing_address_2: line2 } : {}),
    billing_city: String(address.city || '').trim().slice(0, 30),
    billing_pincode: String(address.pincode || ''),
    billing_state: String(address.state || '').trim(),
    billing_country: 'India',
    billing_email: email,
    billing_phone: phone,
    shipping_is_billing: true,
    order_items: order.items.map((item) => ({
      name: String(item.name).slice(0, 200),
      sku: String(skuById.get(String(item.product)) || item.product).slice(-50),
      units: item.quantity,
      // GST-inclusive selling price per piece, as charged (the shop's prices include GST)
      selling_price: item.price,
    })),
    payment_method: order.paymentMethod === 'cod' ? 'COD' : 'Prepaid',
    shipping_charges: order.shippingCharge || 0,
    total_discount: order.discount || 0,
    // The pieces after the coupon; with shipping_charges this is the order total (the COD amount)
    sub_total: roundMoney((order.totalAmount || 0) - (order.shippingCharge || 0)),
    length: parcel.lengthCm,
    breadth: parcel.breadthCm,
    height: parcel.heightCm,
    weight: parcel.weightKg,
  };
};

/**
 * Renews the lock and checks the order may still be shipped: run before every Shiprocket step,
 * so an order cancelled (or delivered) meanwhile never gets a courier or a pickup booked.
 * @returns {Promise<object>} the order as it is now
 */
const stillShippable = async (lock) => {
  const current = await lock.renew();
  const refusal = shipmentRefusal(current);
  if (refusal) throw httpError(409, refusal);
  if (!hasActiveShipment(current)) throw httpError(409, LOCK_LOST);
  return current;
};

/** Step "creating": the Shiprocket order and shipment. */
const createOnShiprocket = async (order, lock) => {
  try {
    const current = await stillShippable(lock);
    const payload = await adhocOrderPayload(current, current.shipment.reference);
    const created = await sr.createAdhocOrder(payload);
    const fields = { srOrderId: created.orderId, shipmentId: created.shipmentId, step: 'created' };
    const extra = {};
    if (created.awb) {
      // The Shiprocket account assigns couriers by itself: the courier is booked already
      Object.assign(fields, {
        awb: created.awb,
        courierId: created.courierId || undefined,
        courierName: created.courierName || undefined,
        trackUrl: defaultTrackUrl(created.awb),
        step: 'awb_assigned',
        status: 'booked',
      });
      Object.assign(extra, { trackingNumber: created.awb, ...(created.courierName ? { courier: created.courierName } : {}) });
    }
    return await saveShipment(order._id, lock, fields, { order: extra });
  } catch (error) {
    await recordError(order._id, lock, 'create', error);
    throw error;
  }
};

/**
 * Starts (or resumes) the shipment: creates the Shiprocket order if it does not exist yet.
 * A shipment that was cancelled is replaced by a new one, sent under <orderNumber>-<attempt>.
 * @returns {Promise<object>} the order
 */
const startShipment = async (orderId) =>
  withShipmentLock(orderId, async (order, lock) => {
    ensureConfigured();
    const refusal = shipmentRefusal(order);
    if (refusal) throw httpError(409, refusal);
    let current = order;
    if (!hasActiveShipment(order)) {
      const attempt = order.shipment ? (order.shipment.attempt || 1) + 1 : 1;
      // Conditional on the lock and on the order still being shippable: a cancel that won the
      // race leaves no shipment behind
      current = await Order.findOneAndUpdate(
        { _id: order._id, shipmentLockOwner: lock.token, orderStatus: { $nin: ['cancelled', 'delivered'] } },
        {
          $set: {
            shipment: {
              provider: 'shiprocket',
              attempt,
              reference: attempt === 1 ? order.orderNumber : `${order.orderNumber}-${attempt}`,
              step: 'creating',
              status: 'created',
              timeline: [],
              version: 0,
              createdAt: new Date(),
            },
          },
        },
        { returnDocument: 'after' }
      );
      if (!current) throw httpError(409, LOCK_LOST);
    }
    if (current.shipment.step === 'creating') current = await createOnShiprocket(current, lock);
    return current;
  });

const rateOf = (courier) => {
  const rate = Number(courier?.rate);
  return Number.isFinite(rate) ? rate : null;
};

/**
 * The couriers that can carry this shipment, cheapest first, and the one offered by default.
 * @returns {Promise<{ couriers: Array<{ id: number, name: string, rate: number|null, etaDays: number|null, etd: string|null, cod: boolean, rating: number|null }>, defaultCourierId: number }>}
 */
const courierOptions = async (order) => {
  ensureConfigured();
  if (!order.shipment?.srOrderId) throw httpError(409, 'Create the shipment first.');
  const { couriers, recommendedId } = await sr.checkServiceability({ order_id: order.shipment.srOrderId });
  if (couriers.length === 0) {
    throw httpError(422, 'No courier serves this delivery PIN code for this parcel. Check the address, or cancel the shipment.');
  }
  const chosen = pickDefaultCourier(couriers, recommendedId);
  const list = couriers
    .map((c) => ({
      id: Number(c.courier_company_id),
      name: String(c.courier_name || 'Courier'),
      rate: rateOf(c),
      etaDays: Number.parseInt(c.estimated_delivery_days, 10) || null,
      etd: typeof c.etd === 'string' && c.etd ? c.etd : null,
      cod: Number(c.cod) === 1,
      rating: Number.isFinite(Number(c.rating)) ? Number(c.rating) : null,
    }))
    .filter((c) => Number.isFinite(c.id))
    .sort((a, b) => (a.rate ?? Infinity) - (b.rate ?? Infinity));
  return { couriers: list, defaultCourierId: Number(chosen.courier_company_id) };
};

/** Step "created" → "awb_assigned": books the courier, once. */
const assignStep = async (order, lock, courierId) => {
  const s = order.shipment;
  try {
    let chosen = Number(courierId) || null;
    if (!chosen) chosen = (await courierOptions(order)).defaultCourierId;
    // Booking charges the wallet: only for an order that is still to be shipped, under our lock
    await stillShippable(lock);
    let result;
    try {
      result = await sr.assignAwb({ shipmentId: s.shipmentId, courierId: chosen });
    } catch (error) {
      // A timeout may still have booked it, and a repeat is refused once it is booked: read the
      // shipment back instead of asking again (a second request could charge twice)
      const unsure = ['timeout', 'unreachable', 'server'].includes(error.code) || /already assigned/i.test(error.message);
      if (!unsure) throw error;
      const record = await sr.getShipment(s.shipmentId);
      if (!record.awb) throw error;
      result = { awb: String(record.awb), courierId: Number(record.sr_courier_id) || chosen, courierName: record.courier || null, pickupScheduledAt: null };
    }
    const now = new Date();
    return await saveShipment(
      order._id,
      lock,
      {
        awb: result.awb,
        courierId: result.courierId || chosen,
        courierName: result.courierName || undefined,
        trackUrl: defaultTrackUrl(result.awb),
        step: 'awb_assigned',
        status: 'booked',
        statusCode: 1,
        statusLabel: 'AWB assigned',
        statusAt: now,
        ...(parseShiprocketDate(result.pickupScheduledAt) ? { pickupScheduledAt: parseShiprocketDate(result.pickupScheduledAt) } : {}),
      },
      {
        order: { trackingNumber: result.awb, ...(result.courierName ? { courier: result.courierName } : {}) },
        push: { code: 1, label: 'Courier booked', location: '', activity: '', at: now },
      }
    );
  } catch (error) {
    await recordError(order._id, lock, 'awb', error);
    throw error;
  }
};

/** Step "awb_assigned" → "pickup_requested": books the pickup; the order becomes 'processing'. */
const pickupStep = async (order, lock) => {
  try {
    await stillShippable(lock);
    const { pickupScheduledAt } = await sr.requestPickup(order.shipment.shipmentId);
    const when = parseShiprocketDate(pickupScheduledAt);
    const saved = await saveShipment(order._id, lock, { step: 'pickup_requested', ...(when ? { pickupScheduledAt: when } : {}) });
    const move = orderMove(saved, 'processing', `Shiprocket pickup booked${saved.shipment.courierName ? ` with ${saved.shipment.courierName}` : ''}`);
    if (!move) return saved;
    const moved = await Order.findOneAndUpdate(
      { _id: saved._id, shipmentLockOwner: lock.token, orderStatus: saved.orderStatus, paymentStatus: saved.paymentStatus },
      { $set: move.set, $push: { statusHistory: { $each: move.history } } },
      { returnDocument: 'after' }
    );
    return moved || (await Order.findById(saved._id));
  } catch (error) {
    await recordError(order._id, lock, 'pickup', error);
    throw error;
  }
};

/** Step "pickup_requested" → "label_ready". */
const labelStep = async (order, lock) => {
  try {
    await lock.renew();
    const labelUrl = await sr.generateLabel(order.shipment.shipmentId);
    return await saveShipment(order._id, lock, { labelUrl, step: 'label_ready' });
  } catch (error) {
    await recordError(order._id, lock, 'label', error);
    throw error;
  }
};

/** Step "label_ready" → "done". */
const manifestStep = async (order, lock) => {
  try {
    await lock.renew();
    const manifestUrl = await sr.generateManifest(order.shipment.shipmentId, order.shipment.srOrderId);
    return await saveShipment(order._id, lock, { manifestUrl, step: 'done' });
  } catch (error) {
    await recordError(order._id, lock, 'manifest', error);
    throw error;
  }
};

/**
 * Runs the remaining steps: courier (the one chosen, else the default), pickup, label, manifest.
 * Stops at the first failure with the error saved on the order; calling it again resumes there.
 * @returns {Promise<object>} the order
 */
const continueShipment = async (orderId, { courierId } = {}) =>
  withShipmentLock(orderId, async (order, lock) => {
    ensureConfigured();
    if (!hasActiveShipment(order)) throw httpError(409, 'Create the shipment first.');
    const refusal = shipmentRefusal(order);
    if (refusal) throw httpError(409, refusal);
    let current = order;
    if (current.shipment.step === 'creating') current = await createOnShiprocket(current, lock);
    if (current.shipment.step === 'created') current = await assignStep(current, lock, courierId);
    if (current.shipment.step === 'awb_assigned') current = await pickupStep(current, lock);
    if (current.shipment.step === 'pickup_requested') current = await labelStep(current, lock);
    if (current.shipment.step === 'label_ready') current = await manifestStep(current, lock);
    return current;
  });

/**
 * Cancels the order's shipment if the courier does not have the parcel yet. The Shiprocket order
 * is cancelled (which releases the AWB and credits its charge back to the wallet).
 * @returns {Promise<object>} the order
 */
const cancelShipment = async (orderId) =>
  withShipmentLock(orderId, async (order, lock) => {
    if (!hasActiveShipment(order)) return order;
    const s = order.shipment;
    if (!BEFORE_PICKUP_STAGES.has(s.status)) {
      throw httpError(409, 'The courier already has this parcel, so its shipment can no longer be cancelled here. Contact Shiprocket to stop it (RTO).');
    }
    if (s.srOrderId) {
      if (!sr.isShiprocketConfigured()) {
        throw httpError(503, 'Shiprocket is not set up on the server, so the shipment cannot be cancelled from here. Cancel it in the Shiprocket panel first.');
      }
      try {
        await lock.renew();
        await sr.cancelOrder(s.srOrderId);
      } catch (error) {
        await recordError(order._id, lock, 'cancel', error);
        throw error;
      }
    }
    const now = new Date();
    return saveShipment(
      order._id,
      lock,
      { status: 'cancelled', statusCode: 8, statusLabel: 'Cancelled', statusAt: now, cancelledAt: now },
      { unsetOrder: ['trackingNumber', 'courier', 'estimatedDelivery', 'shipment.attention'], push: { code: 8, label: 'Shipment cancelled', location: '', activity: '', at: now } }
    );
  });

/** Whether cancelling this order must first cancel its shipment, and whether it can. */
const shipmentBlocksCancel = (order) => {
  if (!hasActiveShipment(order)) return null;
  if (order.shipment.status === 'rto_delivered') return null;
  if (!BEFORE_PICKUP_STAGES.has(order.shipment.status)) {
    return 'The courier already has this parcel, so the order cannot be cancelled now. If it comes back (RTO), you can cancel it then.';
  }
  return null;
};

/**
 * Books the shipment by itself when an order is confirmed, if Settings ask for it
 * (shipping.autoCreateShipment) and Shiprocket is set up. Failures stay on the order for the
 * admin's Resume, and are logged.
 */
const autoShipOnConfirm = async (orderId) => {
  if (!sr.isShiprocketConfigured()) return null;
  const settings = await Settings.findOne().select('shipping.autoCreateShipment').lean();
  if (settings?.shipping?.autoCreateShipment !== true) return null;
  await startShipment(orderId);
  const order = await continueShipment(orderId, {});
  logger.info(`Shipment for order ${order.orderNumber} booked automatically on confirmation`);
  return order;
};

// ---------- Tracking ----------

const clean = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** Courier notes can carry the delivery agent's phone number: numbers of 8+ digits are hidden. */
const maskNumbers = (text) => text.replace(/\+?\d[\d\s-]{7,}\d/g, '…');
/**
 * Courier free text (scan location and activity, labels, failure reasons, courier name) as it may
 * be stored or shown: whitespace tidied, long numbers (phone numbers) hidden, then capped.
 */
const freeText = (value, max) => (typeof value === 'string' ? maskNumbers(value.replace(/\s+/g, ' ').trim()).slice(0, max) : '');

/** Scans as timeline events: only those Shiprocket maps to a status (NA scans are courier notes). */
const scansToEvents = (scans) =>
  (Array.isArray(scans) ? scans : [])
    .map((scan) => {
      const code = Number(scan?.['sr-status']);
      const at = parseShiprocketDate(scan?.date);
      if (!Number.isInteger(code) || code <= 0 || !at) return null;
      return {
        code,
        // Shiprocket's status label, or the shop's own words: never the courier's free text
        label: freeText(tidyLabel(scan['sr-status-label']), 80) || CUSTOMER_LABEL[stageOf(code)] || 'Update',
        location: freeText(scan.location, 120),
        activity: freeText(scan.activity, 160),
        at,
      };
    })
    .filter(Boolean);

/** A tracking webhook body as a tracking update. */
const updateFromWebhook = (body) => ({
  awb: clean(String(body.awb ?? ''), 40),
  code: Number(body.shipment_status_id) || null,
  label: freeText(body.shipment_status, 80),
  courierName: freeText(body.courier_name, 80) || null,
  etd: parseShiprocketDate(body.etd),
  deliveredAt: parseShiprocketDate(body.delivered_date),
  at: parseShiprocketDate(body.date) || parseShiprocketDate(body.current_timestamp) || new Date(),
  scans: body.scans,
  undeliveredReason: freeText(body.undelivered_reason, 120),
  pickupReason: freeText(body.pickup_exception_reason, 120),
  trackUrl: null,
});

/** The tracking API's answer (GET /courier/track/awb) as a tracking update. */
const updateFromTracking = (awb, data) => {
  const track = Array.isArray(data.shipment_track) ? data.shipment_track[0] || {} : {};
  const scans = Array.isArray(data.shipment_track_activities) ? data.shipment_track_activities : [];
  const code = Number(data.shipment_status) || null;
  const latest = scans.map((s) => parseShiprocketDate(s?.date)).filter(Boolean).sort((a, b) => b - a)[0];
  const labelScan = scans.find((s) => Number(s?.['sr-status']) === code);
  return {
    awb,
    code,
    label: freeText(labelScan?.['sr-status-label'] || track.current_status, 80),
    courierName: freeText(track.courier_name, 80) || null,
    etd: parseShiprocketDate(data.etd) || parseShiprocketDate(track.edd),
    deliveredAt: parseShiprocketDate(track.delivered_date),
    at: latest || new Date(),
    scans,
    undeliveredReason: '',
    pickupReason: '',
    trackUrl: data.track_url,
  };
};

const eventKey = (event) => `${new Date(event.at).toISOString()}|${event.code ?? ''}|${event.location || ''}`;

/**
 * Applies a tracking update to the order whose shipment has this AWB.
 * @returns {Promise<{ applied: boolean, order?: object }>} applied is false for an AWB that is not this order's
 */
const applyTrackingUpdate = async (orderId, update) => {
  for (let attempt = 0; attempt < 5; attempt++) {
    const order = await Order.findById(orderId);
    const s = order?.shipment;
    if (!s || !s.awb || s.awb !== update.awb) return { applied: false };

    // Timeline: every scan once, oldest first, the newest MAX_TIMELINE kept
    const known = new Map((s.timeline || []).map((e) => [eventKey(e), e.toObject ? e.toObject() : e]));
    const incoming = scansToEvents(update.scans);
    if (incoming.length === 0 && update.code) {
      incoming.push({ code: update.code, label: tidyLabel(update.label) || CUSTOMER_LABEL[stageOf(update.code)] || 'Update', location: '', activity: '', at: update.at });
    }
    for (const event of incoming) if (!known.has(eventKey(event))) known.set(eventKey(event), event);
    const timeline = [...known.values()].sort((a, b) => new Date(a.at) - new Date(b.at)).slice(-MAX_TIMELINE);

    const set = { 'shipment.timeline': timeline };
    const unset = {};
    const stage = stageOf(update.code);
    // An update older than the stored status (they arrive out of order) changes only the
    // timeline, and a final status (delivered, returned, lost, cancelled) is never replaced
    const newer = !s.statusAt || update.at >= s.statusAt;
    const statusApplies = Boolean(update.code) && newer && !FINAL_STAGES.has(s.status);
    // An unknown code updates the label but keeps the stage (Shiprocket may add statuses)
    const stageApplies = statusApplies && Boolean(stage);
    if (statusApplies) {
      set['shipment.statusCode'] = update.code;
      set['shipment.statusLabel'] = tidyLabel(update.label) || s.statusLabel || '';
      set['shipment.statusAt'] = update.at;
    }
    let move = null;
    if (stageApplies) {
      set['shipment.status'] = stage;
      const attention = attentionFor(stage, update);
      if (attention) set['shipment.attention'] = attention;
      else unset['shipment.attention'] = 1;
      if (order.orderStatus === 'cancelled' && !BEFORE_PICKUP_STAGES.has(stage) && stage !== 'cancelled') {
        set['shipment.attention'] = 'This order is cancelled, but Shiprocket reports its parcel moving. Check the shipment in Shiprocket.';
      } else if (stage === 'cancelled' && !['cancelled', 'delivered'].includes(order.orderStatus)) {
        set['shipment.attention'] = 'The shipment was cancelled in Shiprocket. Create a new shipment, or cancel the order.';
      }
      const target = ORDER_STATUS_BY_STAGE[stage];
      move = orderMove(order, target, `Shiprocket: ${tidyLabel(update.label) || CUSTOMER_LABEL[stage]}`, new Date(), update.deliveredAt || (stage === 'delivered' ? update.at : null));
      if (target && !move && fulfilmentRefusal(order, target)) {
        set['shipment.attention'] = 'Shiprocket reports this parcel moving, but the online payment is not confirmed. Check the payment.';
      }
    }
    if (update.etd) {
      set['shipment.etd'] = update.etd;
      set.estimatedDelivery = update.etd;
    }
    if (update.courierName) {
      set['shipment.courierName'] = update.courierName;
      set.courier = update.courierName;
    }
    if (update.trackUrl) set['shipment.trackUrl'] = safeTrackUrl(update.trackUrl, s.awb);
    if (move) Object.assign(set, move.set);

    const write = { $set: set, $inc: { 'shipment.version': 1 } };
    if (Object.keys(unset).length) write.$unset = unset;
    if (move) write.$push = { statusHistory: { $each: move.history } };
    const saved = await Order.findOneAndUpdate(
      { _id: order._id, 'shipment.version': s.version, orderStatus: order.orderStatus, paymentStatus: order.paymentStatus },
      write,
      { returnDocument: 'after' }
    );
    if (!saved) continue; // something else wrote first: read again and redo
    if (move && (move.to === 'shipped' || move.to === 'delivered')) {
      await notifyShipmentProgress(saved, move.to).catch((error) => logger.error(`Shipment notification failed: ${error.message}`));
    }
    return { applied: true, order: saved };
  }
  throw httpError(409, 'The order kept changing while its tracking was saved. Try again.');
};

/**
 * Asks Shiprocket for the latest tracking of the order's AWB and applies it.
 * @returns {Promise<{ order: object, message: string|null }>}
 */
const refreshTracking = async (orderId) => {
  const order = await Order.findById(orderId);
  if (!order) throw httpError(404, 'Order not found');
  ensureConfigured();
  if (!order.shipment?.awb || order.shipment.status === 'cancelled') throw httpError(409, 'This order has no courier booked yet.');
  const data = await sr.trackAwb(order.shipment.awb);
  if (!data || Number(data.track_status) !== 1) {
    if (data?.track_url) await Order.updateOne({ _id: order._id }, { $set: { 'shipment.trackUrl': safeTrackUrl(data.track_url, order.shipment.awb) } });
    return { order: await Order.findById(orderId), message: 'The courier has not scanned the parcel yet.' };
  }
  const result = await applyTrackingUpdate(order._id, updateFromTracking(order.shipment.awb, data));
  return { order: result.order || (await Order.findById(orderId)), message: null };
};

/**
 * Refreshes up to SYNC_BATCH shipments still on their way, least recently updated first: the
 * fallback for webhooks Shiprocket could not deliver (it never retries one, and a sleeping
 * free-tier server misses them). Stops early when Shiprocket refuses the API user or is busy.
 * @returns {Promise<{ checked: number, updated: number, failed: number }>}
 */
const syncActiveShipments = async () => {
  ensureConfigured();
  const orders = await Order.find({ 'shipment.awb': { $exists: true }, 'shipment.status': { $in: MOVING_STAGES } })
    .sort({ updatedAt: 1 })
    .limit(SYNC_BATCH)
    .select('_id')
    .lean();
  const result = { checked: 0, updated: 0, failed: 0 };
  for (const { _id } of orders) {
    result.checked += 1;
    try {
      const before = await Order.findById(_id).select('shipment.version').lean();
      const { order } = await refreshTracking(_id);
      if ((order?.shipment?.version ?? 0) !== (before?.shipment?.version ?? 0)) result.updated += 1;
    } catch (error) {
      result.failed += 1;
      if (['auth', 'forbidden', 'rate_limited', 'not_configured'].includes(error.code)) break;
    }
  }
  return result;
};

module.exports = {
  MOVING_STAGES,
  parseShiprocketDate,
  istDateTime,
  indianMobile,
  hasActiveShipment,
  customerTracking,
  toCustomerOrder,
  adhocOrderPayload,
  shipmentRefusal,
  shipmentBlocksCancel,
  startShipment,
  courierOptions,
  continueShipment,
  cancelShipment,
  autoShipOnConfirm,
  updateFromWebhook,
  updateFromTracking,
  applyTrackingUpdate,
  refreshTracking,
  syncActiveShipments,
};
