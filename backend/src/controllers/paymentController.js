/**
 * Razorpay payments.
 *
 * The amount is always the order's server-side total: the client says which order to pay,
 * never how much. Razorpay orders are created with payment_capture: 1 (auto-capture), so a
 * successful payment normally reaches 'captured' on its own.
 *
 * An order is marked paid only from paymentStatus 'pending' and only while it is not cancelled.
 * A payment for a cancelled order (for example one expired unpaid after 30 minutes) is recorded
 * on the order with refundRequired: true and left for an admin to refund. A refunded order is
 * never marked paid again.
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
 *             order, that the order belongs to the caller, and then the payment itself, fetched
 *             from Razorpay: status 'captured', same Razorpay order, same amount in paise, INR.
 *   Effect:   paymentStatus 'completed', paidAt, paymentDetails.razorpayPaymentId/razorpaySignature.
 *   Response: 200 { success, message, data: { razorpay_order_id, razorpay_payment_id, orderId, paymentStatus: 'completed' } }
 *             Verifying an already-paid order again with the same payment answers 200.
 *             202 { success: true, message, data: { ..., paymentStatus: 'pending' } } when Razorpay
 *             has only authorized the payment: the payment.captured webhook completes the order.
 *   Errors:   400 (missing fields, bad signature, order id mismatch, payment not successful),
 *             403, 404, 409 (order cancelled: payment recorded for refund; or already refunded),
 *             502 (Razorpay could not be asked about the payment)
 *
 * GET /api/payment/status/:orderId  (Bearer token; the order's owner or the admin panel)
 *   Response: 200 { success, data: { paymentStatus, paymentMethod, razorpayOrderId, razorpayPaymentId, paidAt } }
 *
 * POST /api/guest/payment/create-order and /api/guest/payment/verify  (no account; guest orders)
 *   The same requests and answers as above, plus { token }: the order's private-link token
 *   (utils/guestAccess.js). The order is found by orderId AND that token, never by an id alone;
 *   anything else (unknown order, wrong or expired token, not a guest order) answers 404. Every
 *   other check (amount, currency, Razorpay order binding, signature, replay) is the same code.
 *
 * POST /api/payment/webhook  (Razorpay; X-Razorpay-Signature over the raw body)
 *   Configure in the Razorpay dashboard with the secret in RAZORPAY_WEBHOOK_SECRET and the events
 *   payment.captured, order.paid, payment.failed and refund.processed.
 *   payment.captured and order.paid mark the matching order paid, once, if the amount matches and
 *   the currency is INR. payment.failed records the reason on the order (it stays payable).
 *   refund.processed records each refund once; refunds adding up to the payment mark it refunded.
 *   Every correctly signed event answers 200; a replayed event changes nothing.
 */
const Razorpay = require('razorpay');
const crypto = require('crypto');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const logger = require('../utils/logger');
const { toPaise } = require('../utils/money');
const { isPanelUser } = require('../middleware/auth.middleware');
const { findOrderByGuestLink } = require('../utils/guestAccess');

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
      // Only an unpaid, live order becomes paid: never a refunded or a cancelled one, nor one with
      // a refund already recorded (a refund event that arrived before the capture)
      paymentStatus: 'pending',
      orderStatus: { $ne: 'cancelled' },
      refundedAmount: { $not: { $gt: 0 } },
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

/**
 * Records a payment that arrived for a cancelled order, without marking the order paid,
 * so an admin can refund it. Applied once per payment.
 * @returns {Promise<object|null>} the order when this call recorded it
 */
const recordPaymentForCancelledOrder = (orderId, razorpayOrderId, { paymentId, confirmedBy }) =>
  Order.findOneAndUpdate(
    {
      _id: orderId,
      'paymentDetails.razorpayOrderId': razorpayOrderId,
      orderStatus: 'cancelled',
      paymentStatus: 'pending',
      refundRequired: { $ne: true },
    },
    {
      $set: {
        refundRequired: true,
        'paymentDetails.razorpayPaymentId': paymentId,
        'paymentDetails.confirmedBy': confirmedBy,
      },
    },
    { returnDocument: 'after' }
  );

/**
 * Applies a confirmed payment to its order: paid when the order is live and unpaid, recorded
 * for refund when it was cancelled.
 * @returns {Promise<'paid'|'refund'|null>} null when nothing changed (already applied, or refunded)
 */
const applyConfirmedPayment = async (order, razorpayOrderId, details) => {
  const paid = await markOrderPaid(order._id, razorpayOrderId, details);
  if (paid) {
    logger.info(`Order ${paid.orderNumber} paid (${details.confirmedBy})`);
    return 'paid';
  }
  const recorded = await recordPaymentForCancelledOrder(order._id, razorpayOrderId, details);
  if (recorded) {
    logger.error(
      `Payment ${details.paymentId} arrived for cancelled order ${recorded.orderNumber}: recorded, refund it`
    );
    return 'refund';
  }
  return null;
};

/** True (in an update pipeline) once the order's refunds add up to its whole payment. */
const REFUNDED_IN_FULL = {
  $and: [
    { $gt: ['$paymentDetails.razorpayAmount', 0] },
    { $gte: [{ $ifNull: ['$refundedAmount', 0] }, '$paymentDetails.razorpayAmount'] },
  ],
};

/** Pipeline stage: 'refunded' when refunded in full, otherwise the payment status unchanged. */
const SET_REFUND_STATUS = {
  $set: {
    paymentStatus: { $cond: [REFUNDED_IN_FULL, 'refunded', '$paymentStatus'] },
    refundRequired: { $cond: [REFUNDED_IN_FULL, false, '$refundRequired'] },
  },
};

/**
 * Records a refund Razorpay processed, once per refund id, on the order whose payment it refunds
 * (found by payment id, or by the Razorpay order id when the refund arrives before the payment
 * was recorded). Adding the refund and setting 'refunded' (when the refunds add up to the whole
 * payment) are one atomic write; a replayed event re-applies the status, so nothing is left half
 * done.
 * @returns {Promise<'recorded'|'already-recorded'|'unmatched'|'ignored'>}
 */
const applyRefund = async (refund, payment) => {
  const paymentId = refund?.payment_id || payment?.id;
  if (typeof refund?.id !== 'string' || !refund.id || !paymentId || !Number.isInteger(refund.amount) || refund.amount <= 0) {
    logger.warn('Razorpay refund.processed webhook without refund id, payment id or amount; ignored');
    return 'ignored';
  }
  const byPayment = [{ 'paymentDetails.razorpayPaymentId': paymentId }];
  if (typeof payment?.order_id === 'string' && payment.order_id) {
    byPayment.push({ 'paymentDetails.razorpayOrderId': payment.order_id });
  }
  const order = await Order.findOne({ $or: byPayment }).select('_id orderNumber');
  if (!order) {
    logger.error(`Razorpay refund ${refund.id} for payment ${paymentId} matches no order; Razorpay will retry`);
    return 'unmatched';
  }

  const recorded = await Order.findOneAndUpdate(
    { _id: order._id, 'refunds.refundId': { $ne: refund.id } },
    [
      {
        $set: {
          refunds: {
            $concatArrays: [
              { $ifNull: ['$refunds', []] },
              [{ refundId: { $literal: refund.id }, amount: refund.amount, processedAt: '$$NOW' }],
            ],
          },
          refundedAmount: { $add: [{ $ifNull: ['$refundedAmount', 0] }, refund.amount] },
        },
      },
      SET_REFUND_STATUS,
    ],
    { returnDocument: 'after', updatePipeline: true }
  );
  if (!recorded) {
    // Already recorded: make sure the status it implies is there
    await Order.updateOne({ _id: order._id }, [SET_REFUND_STATUS], { updatePipeline: true });
    return 'already-recorded';
  }
  logger.info(`Razorpay refund ${refund.id} of ${refund.amount} paise recorded on order ${recorded.orderNumber}`);
  return 'recorded';
};

/** Finds the order a create-order request names, by orderId, or by receipt (an _id or orderNumber). */
const findOrderToPay = (body) => {
  const reference = body.orderId ?? body.receipt;
  if (typeof reference !== 'string' || !reference.trim()) return { error: 'orderId is required' };
  const ref = reference.trim();
  if (mongoose.isValidObjectId(ref)) return { query: Order.findById(ref) };
  return { query: Order.findOne({ orderNumber: ref }) };
};

/**
 * Starts (or resumes) the Razorpay payment of an order the caller may pay: answers with the
 * Razorpay order for the order's own total. Shared by the signed-in and guest routes.
 */
const startPayment = async (order, res) => {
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
    payment_capture: 1, // auto-capture: an authorized payment is captured without our call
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
};

/** A Razorpay error while starting a payment: logged, answered 502. */
const startPaymentFailed = (error, res, next) => {
  logger.error(`Create Razorpay order error: ${error.message}`);
  res.status(502);
  next(new Error('Failed to create payment order'));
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
    return await startPayment(order, res);
  } catch (error) {
    startPaymentFailed(error, res, next);
  }
};

/**
 * Create the Razorpay order of a guest order, opened by its private link
 * @route POST /api/guest/payment/create-order
 * @access Public: { orderId, token }
 */
exports.createGuestOrderPayment = async (req, res, next) => {
  try {
    const { orderId, token } = req.body || {};
    const order = await findOrderByGuestLink(orderId, token);
    if (!order) return fail(res, 404, 'Order not found');
    return await startPayment(order, res);
  } catch (error) {
    startPaymentFailed(error, res, next);
  }
};

/**
 * Verifies a payment Razorpay reported for an order. `findOrder` finds the order the caller may
 * verify, after the signature is checked, as { order } or { status, message } to refuse with.
 * Shared by the signed-in and guest routes, so every check below holds for both.
 */
const verifyPaymentFor = async (req, res, findOrder) => {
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

  const found = await findOrder({ orderId, razorpayOrderId });
  if (!found.order) return fail(res, found.status, found.message);
  const { order } = found;

  // A valid signature only proves Razorpay saw this payment for this Razorpay order:
  // it must be the Razorpay order create-order made for this order (and so for its amount)
  if (order.paymentDetails?.razorpayOrderId !== razorpayOrderId) {
    return fail(res, 400, 'Payment does not belong to this order');
  }

  const respond = (status, message, paymentStatus) =>
    res.status(status).json({
      success: true,
      message,
      data: {
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: paymentId,
        orderId: order._id,
        paymentStatus,
      },
    });

  // The signature proves the ids came from Razorpay checkout; Razorpay itself says whether the
  // money was taken, and for which order and amount
  let payment;
  try {
    payment = await getRazorpay().payments.fetch(paymentId);
  } catch (error) {
    logger.error(`Razorpay payment fetch failed for ${paymentId}: ${error.message}`);
    return fail(res, 502, 'Could not confirm the payment with Razorpay. Please try again.');
  }
  if (
    payment?.order_id !== razorpayOrderId ||
    payment?.amount !== order.paymentDetails.razorpayAmount ||
    payment?.currency !== 'INR'
  ) {
    logger.error(`Payment ${paymentId} does not match order ${order.orderNumber} (order, amount or currency)`);
    return fail(res, 400, 'Payment does not match this order');
  }
  if (payment.status === 'authorized') {
    // Auto-capture is on: the payment.captured webhook completes the order shortly
    return respond(202, 'Payment received and being confirmed', 'pending');
  }
  if (payment.status !== 'captured') {
    return fail(res, 400, 'Payment was not completed');
  }

  const outcome = await applyConfirmedPayment(order, razorpayOrderId, {
    paymentId,
    signature,
    confirmedBy: 'checkout',
  });
  if (outcome === 'paid') return respond(200, 'Payment verified successfully', 'completed');
  if (outcome === 'refund') {
    return fail(res, 409, 'This order was cancelled before the payment arrived. The payment will be refunded.');
  }

  // Nothing changed: already paid by this payment (a retried verify, or the webhook got there first)
  const current = await Order.findById(order._id);
  if (current?.paymentStatus === 'completed' && current.paymentDetails?.razorpayOrderId === razorpayOrderId) {
    return respond(200, 'Payment verified successfully', 'completed');
  }
  if (current?.refundRequired) {
    return fail(res, 409, 'This order was cancelled before the payment arrived. The payment will be refunded.');
  }
  return fail(res, 409, 'This order can no longer be paid. Please contact support.');
};

/**
 * Verify Razorpay payment signature
 * @route POST /api/payment/verify
 * @access Private
 */
exports.verifyPayment = async (req, res, next) => {
  try {
    await verifyPaymentFor(req, res, async ({ orderId, razorpayOrderId }) => {
      const order = orderId
        ? await Order.findById(orderId)
        : await Order.findOne({ 'paymentDetails.razorpayOrderId': razorpayOrderId });
      if (!order) return { status: 404, message: 'Order not found' };
      if (!isOwner(order, req.user)) return { status: 403, message: 'Not authorized to verify this order' };
      return { order };
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Verify the payment of a guest order, opened by its private link
 * @route POST /api/guest/payment/verify
 * @access Public: { orderId, token, razorpay_order_id, razorpay_payment_id, razorpay_signature }
 */
exports.verifyGuestOrderPayment = async (req, res, next) => {
  try {
    await verifyPaymentFor(req, res, async ({ orderId }) => {
      const order = await findOrderByGuestLink(orderId, req.body?.token);
      return order ? { order } : { status: 404, message: 'Order not found' };
    });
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
        if (payment.amount !== order.paymentDetails.razorpayAmount || payment.currency !== 'INR') {
          logger.error(
            `Razorpay ${event.event} amount ${payment.amount} ${payment.currency} does not match order ${order.orderNumber} (${order.paymentDetails.razorpayAmount} INR); not marked paid`
          );
          break;
        }
        // payment.captured is captured by definition; order.paid carries the captured payment
        if (payment.status && payment.status !== 'captured') {
          logger.warn(`Razorpay ${event.event} with payment status ${payment.status}; ignored`);
          break;
        }
        await applyConfirmedPayment(order, razorpayOrderId, {
          paymentId: payment.id,
          confirmedBy: 'webhook',
        });
        break;
      }

      case 'payment.failed': {
        // The order stays payable (the shopper may try again); the reason helps support
        const reason = String(payment?.error_description || payment?.error_code || 'unknown').slice(0, 200);
        if (payment?.order_id) {
          await Order.updateOne(
            { 'paymentDetails.razorpayOrderId': payment.order_id, paymentStatus: 'pending' },
            { $set: { 'paymentDetails.lastFailureReason': reason } }
          );
        }
        logger.info(`Razorpay payment failed for Razorpay order ${payment?.order_id}: ${reason}`);
        break;
      }

      case 'refund.processed': {
        const outcome = await applyRefund(event.payload?.refund?.entity, payment);
        // Not 2xx, so Razorpay delivers it again later (its order or payment may not be recorded yet)
        if (outcome === 'unmatched') return fail(res, 503, 'Refund does not match an order yet');
        break;
      }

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
