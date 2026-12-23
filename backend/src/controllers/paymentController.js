/**
 * Razorpay payments.
 *
 * The amount is always the order's server-side total: the client says which order to pay,
 * never how much.
 *
 * POST /api/payment/create-order  (Bearer token)
 *   Request:  { orderId: "<our order _id>" }
 *             Backward compatible: { receipt: "<our order _id or orderNumber>" } is accepted while
 *             the frontend still sends { amount, currency, receipt }. amount and currency are ignored.
 *   Checks:   the order belongs to the caller, uses Razorpay, is not cancelled and is still unpaid.
 *   Response: 200 { success, data: { id, amount, currency, receipt, orderId }, keyId }
 *             id is the Razorpay order id and amount is in paise. Calling it again for the same
 *             order returns the same Razorpay order while the total is unchanged.
 *   Errors:   400 (no order reference, not payable), 403 (someone else's order), 404 (no such order)
 *
 * POST /api/payment/verify  (Bearer token)
 *   Request:  { razorpay_order_id, razorpay_payment_id, razorpay_signature, orderId }
 *             (orderId may be left out: the order is then found by razorpay_order_id.)
 *   Checks:   the HMAC signature, that razorpay_order_id is the one create-order stored on this
 *             order, and that the order belongs to the caller.
 *   Effect:   paymentStatus 'completed', paidAt, paymentDetails.razorpayPaymentId/razorpaySignature.
 *   Response: 200 { success, message, data: { razorpay_order_id, razorpay_payment_id, orderId, paymentStatus } }
 *             Verifying an already-paid order again with the same payment answers 200.
 *   Errors:   400 (missing fields, bad signature, order id mismatch), 403, 404
 *
 * GET /api/payment/status/:orderId  (Bearer token; the order's owner or the admin panel)
 *   Response: 200 { success, data: { paymentStatus, paymentMethod, razorpayOrderId, razorpayPaymentId, paidAt } }
 *
 * POST /api/payment/webhook  (Razorpay; X-Razorpay-Signature over the raw body)
 *   payment.captured and order.paid mark the matching order paid, once, if the amount matches.
 */
const Razorpay = require('razorpay');
const crypto = require('crypto');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const logger = require('../utils/logger');
const { toPaise } = require('../utils/money');
const { isPanelUser } = require('../middleware/auth.middleware');

let razorpayClient = null;

/** The Razorpay SDK client, created on first use so the app can start without payment keys. */
const getRazorpay = () => {
  if (!razorpayClient) {
    razorpayClient = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    });
  }
  return razorpayClient;
};

/** Replaces the Razorpay client. Tests use it to stub the SDK; pass null to go back to the real one. */
const setRazorpayClient = (client) => {
  razorpayClient = client;
};

const fail = (res, status, message) => res.status(status).json({ success: false, message });

/** Constant-time comparison of two hex HMAC digests. */
const signaturesMatch = (expectedHex, receivedHex) => {
  if (typeof receivedHex !== 'string' || !/^[0-9a-f]+$/i.test(receivedHex)) return false;
  const expected = Buffer.from(expectedHex, 'hex');
  const received = Buffer.from(receivedHex, 'hex');
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
};

const isOwner = (order, user) => order.user?.toString() === user._id.toString();

/**
 * Marks an order paid, only if it is not paid yet and still carries this Razorpay order id.
 * The condition and the write are one operation, so verify and the webhook cannot both apply it.
 * @returns {Promise<object|null>} the updated order, or null when nothing changed
 */
const markOrderPaid = (orderId, razorpayOrderId, { paymentId, signature, confirmedBy }) =>
  Order.findOneAndUpdate(
    {
      _id: orderId,
      'paymentDetails.razorpayOrderId': razorpayOrderId,
      paymentStatus: { $ne: 'completed' },
    },
    {
      $set: {
        paymentStatus: 'completed',
        paidAt: new Date(),
        'paymentDetails.razorpayPaymentId': paymentId,
        ...(signature ? { 'paymentDetails.razorpaySignature': signature } : {}),
        'paymentDetails.confirmedBy': confirmedBy,
      },
    },
    { returnDocument: 'after' }
  );

/** Finds the order a create-order request names, by orderId, or by receipt (an _id or orderNumber). */
const findOrderToPay = (body) => {
  const reference = body.orderId ?? body.receipt;
  if (typeof reference !== 'string' || !reference.trim()) return { error: 'orderId is required' };
  const ref = reference.trim();
  if (mongoose.isValidObjectId(ref)) return { query: Order.findById(ref) };
  return { query: Order.findOne({ orderNumber: ref }) };
};

/**
 * Create Razorpay order
 * @route POST /api/payment/create-order
 * @access Private
 */
exports.createOrder = async (req, res, next) => {
  try {
    const { query, error } = findOrderToPay(req.body || {});
    if (error) return fail(res, 400, error);

    const order = await query;
    if (!order) return fail(res, 404, 'Order not found');
    if (!isOwner(order, req.user)) return fail(res, 403, 'Not authorized to pay for this order');
    if (order.paymentMethod !== 'razorpay') return fail(res, 400, 'This order is not paid online');
    if (order.orderStatus === 'cancelled') return fail(res, 400, 'This order has been cancelled');
    if (order.paymentStatus === 'completed') return fail(res, 400, 'This order is already paid');
    if (order.paymentStatus !== 'pending') return fail(res, 400, 'This order cannot be paid online');

    const amount = toPaise(order.totalAmount);
    if (!Number.isInteger(amount) || amount <= 0) return fail(res, 400, 'This order has no amount to pay');
    const currency = 'INR';
    const receipt = order.orderNumber;

    const respond = (razorpayOrderId) =>
      res.status(200).json({
        success: true,
        data: { id: razorpayOrderId, amount, currency, receipt, orderId: order._id },
        keyId: process.env.RAZORPAY_KEY_ID, // Send key ID to frontend
      });

    // Reuse the Razorpay order from an earlier attempt while the amount is unchanged
    const existing = order.paymentDetails?.razorpayOrderId;
    if (existing && order.paymentDetails.razorpayAmount === amount) {
      return respond(existing);
    }

    const razorpayOrder = await getRazorpay().orders.create({
      amount,
      currency,
      receipt,
      notes: { orderId: order._id.toString() },
    });

    // Store it only if no other request stored one meanwhile; otherwise answer with the stored one
    const stored = await Order.findOneAndUpdate(
      {
        _id: order._id,
        paymentStatus: 'pending',
        'paymentDetails.razorpayOrderId': existing ?? { $exists: false },
      },
      {
        $set: {
          'paymentDetails.razorpayOrderId': razorpayOrder.id,
          'paymentDetails.razorpayAmount': amount,
        },
      },
      { returnDocument: 'after' }
    );
    if (stored) return respond(razorpayOrder.id);

    const current = await Order.findById(order._id);
    if (current?.paymentStatus === 'completed') return fail(res, 400, 'This order is already paid');
    if (current?.paymentDetails?.razorpayOrderId) return respond(current.paymentDetails.razorpayOrderId);
    return fail(res, 409, 'The order changed while starting the payment. Please try again.');
  } catch (error) {
    logger.error(`Create Razorpay order error: ${error.message}`);
    res.status(502);
    next(new Error('Failed to create payment order'));
  }
};

/**
 * Verify Razorpay payment signature
 * @route POST /api/payment/verify
 * @access Private
 */
exports.verifyPayment = async (req, res, next) => {
  try {
    const {
      razorpay_order_id: razorpayOrderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: signature,
      orderId, // Our database order ID
    } = req.body || {};

    if (![razorpayOrderId, paymentId, signature].every((value) => typeof value === 'string' && value)) {
      return fail(res, 400, 'Missing payment verification parameters');
    }
    if (orderId !== undefined && !mongoose.isValidObjectId(orderId)) {
      return fail(res, 400, 'Invalid order ID');
    }

    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) {
      // Without the secret no signature can be checked: refuse rather than accept anything
      logger.error('Payment verification refused: RAZORPAY_KEY_SECRET is not configured');
      return fail(res, 503, 'Online payments are not configured');
    }
    const expected = crypto
      .createHmac('sha256', keySecret)
      .update(`${razorpayOrderId}|${paymentId}`)
      .digest('hex');
    if (!signaturesMatch(expected, signature)) {
      return fail(res, 400, 'Invalid payment signature');
    }

    const order = orderId
      ? await Order.findById(orderId)
      : await Order.findOne({ 'paymentDetails.razorpayOrderId': razorpayOrderId });
    if (!order) return fail(res, 404, 'Order not found');
    if (!isOwner(order, req.user)) return fail(res, 403, 'Not authorized to verify this order');

    // A valid signature only proves Razorpay saw this payment for this Razorpay order:
    // it must be the Razorpay order create-order made for this order (and so for its amount)
    if (order.paymentDetails?.razorpayOrderId !== razorpayOrderId) {
      return fail(res, 400, 'Payment does not belong to this order');
    }

    const respond = (paidOrder) =>
      res.status(200).json({
        success: true,
        message: 'Payment verified successfully',
        data: {
          razorpay_order_id: razorpayOrderId,
          razorpay_payment_id: paymentId,
          orderId: paidOrder._id,
          paymentStatus: paidOrder.paymentStatus,
        },
      });

    const paid = await markOrderPaid(order._id, razorpayOrderId, {
      paymentId,
      signature,
      confirmedBy: 'checkout',
    });
    if (paid) {
      logger.info(`Order ${paid.orderNumber} paid (verified at checkout)`);
      return respond(paid);
    }

    // Nothing changed: already paid, by this payment (a retried verify, or the webhook got there first)
    const current = await Order.findById(order._id);
    if (current?.paymentStatus === 'completed' && current.paymentDetails?.razorpayOrderId === razorpayOrderId) {
      return respond(current);
    }
    return fail(res, 409, 'The order changed during verification. Please contact support.');
  } catch (error) {
    next(error);
  }
};

/**
 * Get payment status
 * @route GET /api/payment/status/:orderId
 * @access Private (owner or admin panel)
 */
exports.getPaymentStatus = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.orderId).select(
      'user paymentMethod paymentStatus paymentDetails paidAt'
    );

    // Someone else's order answers like a missing one, so ids cannot be probed
    if (!order || (!isOwner(order, req.user) && !isPanelUser(req.user))) {
      return fail(res, 404, 'Order not found');
    }

    res.status(200).json({
      success: true,
      data: {
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        razorpayOrderId: order.paymentDetails?.razorpayOrderId,
        razorpayPaymentId: order.paymentDetails?.razorpayPaymentId,
        paidAt: order.paidAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Handle Razorpay webhook
 * @route POST /api/payment/webhook
 * @access Public (signature verified against the raw body; app.js mounts express.raw for it)
 */
exports.handleWebhook = async (req, res, next) => {
  try {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!webhookSecret) {
      logger.warn('Razorpay webhook received but RAZORPAY_WEBHOOK_SECRET is not configured');
      return fail(res, 500, 'Webhook not configured');
    }

    const rawBody = req.body;
    if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) {
      return fail(res, 400, 'Invalid webhook body');
    }

    const expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
    if (!signaturesMatch(expected, req.headers['x-razorpay-signature'])) {
      return fail(res, 400, 'Invalid webhook signature');
    }

    let event;
    try {
      event = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return fail(res, 400, 'Invalid webhook body');
    }

    const payment = event.payload?.payment?.entity;
    switch (event.event) {
      case 'payment.captured':
      case 'order.paid': {
        const razorpayOrderId = event.payload?.order?.entity?.id || payment?.order_id;
        if (!razorpayOrderId || !payment?.id) {
          logger.warn(`Razorpay ${event.event} webhook without order or payment id`);
          break;
        }
        const order = await Order.findOne({ 'paymentDetails.razorpayOrderId': razorpayOrderId });
        if (!order) {
          logger.warn(`Razorpay ${event.event} for unknown Razorpay order ${razorpayOrderId}`);
          break;
        }
        if (payment.amount !== order.paymentDetails.razorpayAmount) {
          logger.error(
            `Razorpay ${event.event} amount ${payment.amount} does not match order ${order.orderNumber} (${order.paymentDetails.razorpayAmount}); not marked paid`
          );
          break;
        }
        const paid = await markOrderPaid(order._id, razorpayOrderId, {
          paymentId: payment.id,
          confirmedBy: 'webhook',
        });
        if (paid) logger.info(`Order ${paid.orderNumber} paid (Razorpay ${event.event} webhook)`);
        break;
      }

      case 'payment.failed':
        logger.info(`Razorpay payment failed for Razorpay order ${payment?.order_id}`);
        break;

      default:
        logger.info(`Unhandled Razorpay webhook event: ${event.event}`);
    }

    // Answer 200 for every correctly signed event, so Razorpay does not retry it
    res.status(200).json({ success: true });
  } catch (error) {
    next(error);
  }
};

exports.setRazorpayClient = setRazorpayClient;
