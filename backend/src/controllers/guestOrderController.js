/**
 * Guest checkout: ordering without an account, and coming back to the order by its private link.
 *
 * Pricing, stock, coupons and payment are the signed-in checkout's own code (orderController's
 * priceCart, reserveStock and createWithUniqueOrderNumber; paymentController's shared payment
 * steps): the client says which pieces and how many, never a price. What differs is who the
 * customer is, and how they come back:
 *
 * Limits, per normalised email AND per E.164 phone (and 10 orders an hour per client address,
 * rateLimit.middleware.js): at most GUEST_ORDERS_PER_HOUR orders in the last hour and
 * GUEST_OPEN_ORDERS orders still pending and unpaid (each holds stock). They are checked before the
 * order and counted again once it exists, among the orders created up to it, so parallel requests
 * cannot all slip under a limit: one over it is removed and its stock and coupon use given back,
 * as the signed-in open-order cap does. Every limit answers with the same message (GUEST_LIMIT),
 * which does not say which detail hit it.
 *
 * Coupons: the per-customer limit counts the guest's email and phone (utils/couponRules.js), so a
 * "once per customer" coupon cannot be used again by changing only one of them. There is no
 * first-order or welcome-only coupon type in the shop: guests may use any coupon a signed-in
 * customer may, under the same per-customer limit.
 *
 * Delivery: with Shiprocket set up, the PIN code must have a courier, and a COD order a courier that
 * takes COD (utils/deliveryCheck.js deliveryRefusal, as for signed-in orders); when Shiprocket
 * cannot be reached the order goes through. The private link shows tracking as customerTracking
 * (utils/shipments.js): courier, AWB, link and scans, never the shipment record.
 *
 * Accounts: a guest may use an email that has an account; nothing in any answer says so, and the
 * order joins that account only once the account has proved the email (utils/guestOrders.js).
 *
 * Access: the order answers to its id together with its private-link token (utils/guestAccess.js),
 * which only this request's answer and the order's own email ever carry. When mail is not
 * configured the confirmation cannot go out: that is logged as an error, and the thank-you page
 * shows the link, so the guest always leaves with it.
 *
 * POST /api/guest/orders/quote  { items, couponCode?, email?, phone? }
 *   200 { success, data: quote }  as POST /api/orders/quote
 * POST /api/guest/orders        { items, shippingAddress, paymentMethod, couponCode?, email }
 *   201 { success, data: { order, access: { orderId, token } } }
 *   400 (validation, stock, coupon, COD), 404 (no such product), 429 (a limit)
 * POST /api/guest/orders/view   { orderId, token }
 *   200 { success, data: { order } }   404 for anything else (unknown, wrong or expired link)
 * POST /api/guest/orders/find   { email, orderNumber }
 *   200 always, with FIND_ORDER_RESPONSE: when a guest order with that number and email exists,
 *   a new private link goes to that email (in the background, so the answer takes as long either way)
 * All take JSON only (415 otherwise) and pass the CORS allow-list (app.js).
 */
const Order = require('../models/Order');
const logger = require('../utils/logger');
const { isMailConfigured } = require('../config/email');
const { sendOrderConfirmation, sendGuestOrderLink } = require('../utils/emailService');
const { runInBackground } = require('../utils/backgroundTask');
const { codRefusal } = require('../utils/orderPricing');
const { couponCustomer, redeemCoupon, releaseCoupon } = require('../utils/couponRules');
const { toE164 } = require('../utils/phone');
const { issueGuestToken, findOrderByGuestLink, addGuestLink, guestOrderLink } = require('../utils/guestAccess');
const { FIND_ORDER_RESPONSE } = require('../middleware/rateLimit.middleware');
const { deliveryRefusal } = require('../utils/deliveryCheck');
const { customerTracking } = require('../utils/shipments');
const {
  httpError,
  priceCart,
  quoteBody,
  quoteErrorBody,
  reserveStock,
  restoreStock,
  createWithUniqueOrderNumber,
} = require('./orderController');

const GUEST_ORDERS_PER_HOUR = 5;
const GUEST_OPEN_ORDERS = 3;
const HOUR_MS = 60 * 60 * 1000;
const GUEST_LIMIT =
  'We cannot take another order with these details right now. Please complete or wait for your earlier orders, or try again later.';
const LINK_NOT_FOUND = 'We could not find an order for this link. It may have expired: use "Find my order" to get a new one.';

/**
 * True when the guest's email or phone is at a limit. With `upTo` (the order just created), only
 * orders created up to it count, and a count above the limit means this order is over it.
 */
const overGuestLimits = async ({ email, phone }, upTo) => {
  const since = new Date(Date.now() - HOUR_MS);
  const upToFilter = upTo ? { _id: { $lte: upTo } } : {};
  const open = { orderStatus: 'pending', paymentStatus: 'pending' };
  const [emailHour, phoneHour, emailOpen, phoneOpen] = await Promise.all([
    Order.countDocuments({ 'guest.email': email, createdAt: { $gte: since }, ...upToFilter }),
    Order.countDocuments({ 'guest.phone': phone, createdAt: { $gte: since }, ...upToFilter }),
    Order.countDocuments({ 'guest.email': email, ...open, ...upToFilter }),
    Order.countDocuments({ 'guest.phone': phone, ...open, ...upToFilter }),
  ]);
  const atLimit = (count, limit) => (upTo ? count > limit : count >= limit);
  return (
    atLimit(emailHour, GUEST_ORDERS_PER_HOUR) ||
    atLimit(phoneHour, GUEST_ORDERS_PER_HOUR) ||
    atLimit(emailOpen, GUEST_OPEN_ORDERS) ||
    atLimit(phoneOpen, GUEST_OPEN_ORDERS)
  );
};

/** What a private link shows of an order: nothing internal (no notes, ids of staff, links, keys). */
const guestOrderView = (order) => ({
  _id: order._id,
  orderNumber: order.orderNumber,
  items: order.items.map(({ product, name, image, price, quantity, subtotal }) => ({
    product,
    name,
    image,
    price,
    quantity,
    subtotal,
  })),
  shippingAddress: order.shippingAddress,
  paymentMethod: order.paymentMethod,
  paymentStatus: order.paymentStatus,
  orderStatus: order.orderStatus,
  statusHistory: (order.statusHistory || []).map(({ status, timestamp }) => ({ status, timestamp })),
  subtotal: order.subtotal,
  discount: order.discount,
  couponCode: order.couponCode,
  shippingCharge: order.shippingCharge,
  tax: order.tax,
  totalAmount: order.totalAmount,
  trackingNumber: order.trackingNumber,
  courier: order.courier,
  estimatedDelivery: order.estimatedDelivery,
  deliveredAt: order.deliveredAt,
  cancelledAt: order.cancelledAt,
  cancellationReason: order.cancellationReason,
  createdAt: order.createdAt,
  // Courier, AWB, tracking link and scans only: never the label, manifest or Shiprocket ids
  tracking: customerTracking(order),
});

/** Answers an error thrown with a status (priceCart, reserveStock, httpError); anything else goes on. */
const answerKnown = (error, res, next, label) => {
  if (error.status) return res.status(error.status).json(quoteErrorBody(error));
  logger.error(`${label}: ${error.name}: ${error.message}`);
  return next(error);
};

// @route POST /api/guest/orders/quote
const quoteGuestOrder = async (req, res, next) => {
  try {
    const { items, couponCode, email, phone } = req.body;
    // The coupon's per-customer limit is checked for the details given so far; placing the order
    // checks it again with both
    const customer = couponCustomer({ email, phone: toE164(phone) ?? undefined, guest: true });
    const priced = await priceCart({ items, couponCode, customer });
    res.status(200).json({ success: true, data: quoteBody(priced) });
  } catch (error) {
    answerKnown(error, res, next, 'Error quoting guest order');
  }
};

// @route POST /api/guest/orders
const createGuestOrder = async (req, res, next) => {
  try {
    const { items, shippingAddress, paymentMethod, couponCode, email } = req.body;
    // Both normalised by the route: the email as signup stores it, the phone as E.164
    const guest = { email, phone: shippingAddress.phone, name: shippingAddress.fullName };

    if (await overGuestLimits(guest)) throw httpError(429, GUEST_LIMIT);

    const customer = couponCustomer({ email: guest.email, phone: guest.phone, guest: true });
    const { lines, orderItems, subtotal, coupon, discount, rules, shippingCharge, tax, totalAmount } =
      await priceCart({ items, couponCode, customer });

    if (paymentMethod === 'cod') {
      const refusal = codRefusal(totalAmount, rules);
      if (refusal) throw httpError(400, refusal);
    }

    // With Shiprocket set up: a courier must deliver to the PIN code (and take COD for a COD order)
    const undeliverable = await deliveryRefusal({ pincode: shippingAddress.pincode, lines, paymentMethod });
    if (undeliverable) throw httpError(400, undeliverable);

    // Take the stock, then the coupon use, then save; undo the earlier steps if a later one fails
    const reserved = await reserveStock(lines);
    const { token, entry } = issueGuestToken();
    let couponKeys;
    let order;
    try {
      if (coupon) {
        const redeemed = await redeemCoupon(coupon, customer);
        if (!redeemed.redeemed) throw httpError(400, 'This coupon can no longer be used');
        couponKeys = redeemed.keys;
      }

      order = await createWithUniqueOrderNumber({
        guest,
        guestAccess: [entry],
        items: orderItems,
        shippingAddress,
        paymentMethod,
        couponCode: coupon ? coupon.code : undefined,
        coupon: coupon ? coupon._id : undefined,
        couponKeys,
        subtotal,
        discount,
        shippingCharge,
        tax,
        totalAmount,
        paymentStatus: 'pending',
        orderStatus: 'pending',
      });

      // Parallel requests may all have passed the check above: count again with this order in
      if (await overGuestLimits(guest, order._id)) {
        await Order.deleteOne({ _id: order._id });
        order = null;
        throw httpError(429, GUEST_LIMIT);
      }
    } catch (error) {
      await restoreStock(reserved);
      if (couponKeys) {
        await releaseCoupon(coupon._id, couponKeys).catch((releaseError) =>
          logger.error(`Coupon ${coupon.code} use could not be released: ${releaseError.message}`)
        );
      }
      throw error;
    }

    const link = guestOrderLink(order._id, token);
    if (isMailConfigured()) {
      await order.populate('items.product', 'name images');
      const emailOrder = {
        ...order.toObject(),
        itemsPrice: subtotal,
        shippingPrice: shippingCharge,
        taxPrice: tax,
        discountAmount: discount,
      };
      runInBackground('Guest order confirmation email', () =>
        sendOrderConfirmation(emailOrder, { email: guest.email, name: guest.name }, { orderLink: link })
      );
    } else {
      // Loud on purpose: the guest's only other copy of the link is the thank-you page
      logger.error(
        `GUEST ORDER ${order.orderNumber}: confirmation and private link NOT emailed: mail is not configured (EMAIL_HOST, EMAIL_USER, EMAIL_PASS). The shopper was shown the link on the thank-you page.`
      );
    }

    res.status(201).json({
      success: true,
      message: 'Order created successfully',
      data: { order: guestOrderView(order), access: { orderId: order._id, token } },
    });
  } catch (error) {
    answerKnown(error, res, next, 'Error creating guest order');
  }
};

// @route POST /api/guest/orders/view
const viewGuestOrder = async (req, res, next) => {
  try {
    const order = await findOrderByGuestLink(req.body.orderId, req.body.token);
    if (!order) return res.status(404).json({ success: false, message: LINK_NOT_FOUND });
    res.status(200).json({ success: true, data: { order: guestOrderView(order) } });
  } catch (error) {
    next(error);
  }
};

// @route POST /api/guest/orders/find
const findGuestOrder = async (req, res, next) => {
  try {
    const { email, orderNumber } = req.body;
    const order = await Order.findOne({ orderNumber, 'guest.email': email }).select('_id orderNumber guest');
    if (order) {
      // In the background, so a match takes as long to answer as no match
      runInBackground('Find my order email', async () => {
        if (!isMailConfigured()) {
          logger.error(
            `FIND MY ORDER for ${order.orderNumber}: private link NOT emailed: mail is not configured (EMAIL_HOST, EMAIL_USER, EMAIL_PASS)`
          );
          return;
        }
        const token = await addGuestLink(order._id);
        if (!token) throw new Error(`no link could be added to order ${order.orderNumber}`);
        await sendGuestOrderLink(order, { email: order.guest.email, name: order.guest.name }, guestOrderLink(order._id, token));
      });
    }
    res.status(200).json(FIND_ORDER_RESPONSE);
  } catch (error) {
    next(error);
  }
};

module.exports = {
  GUEST_ORDERS_PER_HOUR,
  GUEST_OPEN_ORDERS,
  GUEST_LIMIT,
  quoteGuestOrder,
  createGuestOrder,
  viewGuestOrder,
  findGuestOrder,
  guestOrderView,
};
