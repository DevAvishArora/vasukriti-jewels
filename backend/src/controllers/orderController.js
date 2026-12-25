const Order = require('../models/Order');
const Product = require('../models/Product');
const logger = require('../utils/logger');
const { sendOrderConfirmation, sendShippingUpdate, sendGuestOrderLink } = require('../utils/emailService');
const { isMailConfigured } = require('../config/email');
const { addGuestLink, guestOrderLink } = require('../utils/guestAccess');
const { runInBackground } = require('../utils/backgroundTask');
const { escapeRegex, parsePagination } = require('../utils/queryHelpers');
const { roundMoney } = require('../utils/money');
const { generateOrderNumber } = require('../utils/orderNumber');
const { evaluateCoupon, redeemCoupon, releaseCoupon, couponCustomer } = require('../utils/couponRules');
const { loadPricingRules, priceOrder, codRefusal } = require('../utils/orderPricing');
const { isPanelUser } = require('../middleware/auth.middleware');
const { ORDER_TRANSITIONS, canTransition, canMoveOrder, fulfilmentRefusal } = require('../utils/orderStatus');
const { deliveryRefusal } = require('../utils/deliveryCheck');
const {
  toCustomerOrder,
  hasActiveShipment,
  shipmentBlocksCancel,
  cancelShipment,
  autoShipOnConfirm,
} = require('../utils/shipments');

const ORDER_SORT_FIELDS = ['createdAt', 'updatedAt', 'totalAmount', 'orderNumber', 'orderStatus', 'paymentStatus'];
const MAX_ORDER_NUMBER_ATTEMPTS = 5;


/** What the shopper is told when a piece has fewer left than asked for: sold out, or how many. */
const stockShortMessage = (name, stock) =>
  stock > 0 ? `Only ${stock} left of ${name}` : `${name} is sold out. Remove it from your bag to continue.`;

/** How many unpaid orders still awaiting the shop (status 'pending') one customer may hold. */
const MAX_OPEN_ORDERS_PER_USER = 5;

const httpError = (status, message) => Object.assign(new Error(message), { status });

/**
 * Merges order lines per product and checks each quantity is a whole number of at least 1.
 * @returns {Array<{ product: string, quantity: number }>}
 */
const mergeOrderLines = (items) => {
  const quantities = new Map();
  for (const item of items) {
    const quantity = Number(item?.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) {
      throw httpError(400, 'Quantity must be a whole number of at least 1');
    }
    const productId = String(item.product);
    quantities.set(productId, (quantities.get(productId) || 0) + quantity);
  }
  return [...quantities].map(([product, quantity]) => ({ product, quantity }));
};

/** Puts stock back for lines whose decrement already happened. Logs any line it cannot restore. */
const restoreStock = async (lines) => {
  for (const line of lines) {
    try {
      await Product.updateOne({ _id: line.product }, { $inc: { stock: line.quantity } });
    } catch (error) {
      logger.error(
        `Stock restore failed for product ${line.product} (+${line.quantity}); fix it by hand: ${error.message}`
      );
    }
  }
};

/**
 * Takes stock for every line. Each decrement is conditional on enough stock and an active
 * product, in one database operation, so two buyers cannot both take the last piece.
 * If a line fails, the lines already taken are put back and a 400 is thrown.
 */
const reserveStock = async (lines) => {
  const reserved = [];
  for (const line of lines) {
    const updated = await Product.findOneAndUpdate(
      { _id: line.product, isActive: true, stock: { $gte: line.quantity } },
      { $inc: { stock: -line.quantity } },
      { returnDocument: 'after', projection: { _id: 1 } }
    );
    if (!updated) {
      await restoreStock(reserved);
      const current = await Product.findById(line.product).select('name stock isActive').lean();
      if (!current || !current.isActive) {
        throw httpError(400, `${line.name} is no longer available`);
      }
      throw httpError(400, stockShortMessage(current.name, current.stock));
    }
    reserved.push(line);
  }
  return reserved;
};

/** Creates the order, retrying with a new order number on the rare duplicate. */
const createWithUniqueOrderNumber = async (data) => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await Order.create({ ...data, orderNumber: generateOrderNumber() });
    } catch (error) {
      const duplicateNumber = error?.code === 11000 && error.keyPattern?.orderNumber;
      if (!duplicateNumber || attempt >= MAX_ORDER_NUMBER_ATTEMPTS) throw error;
    }
  }
};

/**
 * Gives back what a cancelled order held: its stock, and its coupon use once.
 * Call it only from the request that won the move to 'cancelled', so stock is restored once;
 * the coupon is guarded by couponReleased as well, so it is never released twice.
 */
const releaseCancelledOrder = async (order) => {
  await restoreStock(order.items.map((item) => ({ product: item.product, quantity: item.quantity })));
  if (!order.coupon) return;
  const claimed = await Order.updateOne(
    { _id: order._id, coupon: order.coupon, couponReleased: { $ne: true } },
    { $set: { couponReleased: true } }
  );
  if (claimed.modifiedCount === 1) {
    // The keys the use was counted under; an order from before guest checkout counted its user
    const counted = await Order.findById(order._id).select('+couponKeys user').lean();
    await releaseCoupon(order.coupon, counted?.couponKeys ?? counted?.user ?? order.user).catch((error) =>
      logger.error(`Coupon use for order ${order.orderNumber} could not be released: ${error.message}`)
    );
  }
};

/**
 * Moves an order to 'cancelled' only if it is still in status `from`, in one operation.
 * @returns {Promise<object|null>} the cancelled order, or null when another request changed it first
 */
const cancelOrderIfStatus = async (orderId, from, note, extraFilter = {}) => {
  const now = new Date();
  const cancelled = await Order.findOneAndUpdate(
    { _id: orderId, orderStatus: from, ...extraFilter },
    {
      $set: { orderStatus: 'cancelled', cancelledAt: now, cancellationReason: note },
      $push: { statusHistory: { status: 'cancelled', timestamp: now, note } },
    },
    { returnDocument: 'after' }
  );
  if (cancelled) await releaseCancelledOrder(cancelled);
  return cancelled;
};

const DEFAULT_UNPAID_ORDER_TTL_MINUTES = 30;

/**
 * Cancels online-payment orders still unpaid after `ttlMinutes`, giving back their stock and
 * coupon use, so abandoned checkouts do not hold either for ever. A payment that still arrives
 * later is recorded on the order with refundRequired (see paymentController).
 * @returns {Promise<number>} how many orders were cancelled
 */
const expireUnpaidOrders = async ({ ttlMinutes = DEFAULT_UNPAID_ORDER_TTL_MINUTES, now = new Date() } = {}) => {
  const cutoff = new Date(now.getTime() - ttlMinutes * 60 * 1000);
  const stale = await Order.find({
    paymentMethod: 'razorpay',
    paymentStatus: 'pending',
    orderStatus: 'pending',
    createdAt: { $lt: cutoff },
  })
    .select('_id orderNumber')
    .lean();

  let expired = 0;
  for (const order of stale) {
    const cancelled = await cancelOrderIfStatus(
      order._id,
      'pending',
      `Payment not completed within ${ttlMinutes} minutes`,
      { paymentStatus: 'pending' }
    );
    if (cancelled) {
      expired += 1;
      logger.info(`Order ${order.orderNumber} expired unpaid; stock and coupon released`);
    }
  }
  return expired;
};

// @desc    Get all orders (Admin)
// @route   GET /api/orders
// @access  Private/Admin
const getOrders = async (req, res, next) => {
  try {
    const {
      status,
      paymentStatus,
      search,
      startDate,
      endDate,
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = req.query;
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 10 });

    const query = {};

    // Filter by order status
    if (typeof status === 'string' && status) {
      query.orderStatus = status;
    }

    // Filter by payment status
    if (typeof paymentStatus === 'string' && paymentStatus) {
      query.paymentStatus = paymentStatus;
    }

    // Search by order number or customer name
    const pattern = escapeRegex(search);
    if (pattern) {
      query.$or = [
        { orderNumber: { $regex: pattern, $options: 'i' } },
        { 'shippingAddress.fullName': { $regex: pattern, $options: 'i' } },
        { 'guest.email': { $regex: pattern, $options: 'i' } },
      ];
    }

    // Filter by date range
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) query.createdAt.$lte = new Date(endDate);
    }

    const sortField = ORDER_SORT_FIELDS.includes(sortBy) ? sortBy : 'createdAt';
    const sort = { [sortField]: sortOrder === 'asc' ? 1 : -1 };

    const orders = await Order.find(query)
      .populate('user', 'fullName email phone')
      .sort(sort)
      .limit(limit)
      .skip(skip);

    const total = await Order.countDocuments(query);

    res.status(200).json({
      success: true,
      data: {
        orders,
        pagination: {
          total,
          page,
          pages: Math.ceil(total / limit),
          limit,
        },
      },
    });
  } catch (error) {
    logger.error('Error fetching orders:', error);
    next(error);
  }
};

// @desc    Get single order
// @route   GET /api/orders/:id
// @access  Private
const getOrder = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id)
      .populate('user', 'fullName email phone')
      .populate('items.product', 'name slug');

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found',
      });
    }

    // Check if user is admin or order owner (the owner may have been deleted: populate gives null)
    const ownerId = order.user?._id?.toString();
    if (!isPanelUser(req.user) && ownerId !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized to view this order',
      });
    }

    // The admin panel gets the whole order; its customer gets the shipment as a tracking summary
    res.status(200).json({
      success: true,
      data: { order: isPanelUser(req.user) ? order : toCustomerOrder(order) },
    });
  } catch (error) {
    logger.error('Error fetching order:', error);
    next(error);
  }
};

/**
 * Prices a cart exactly as an order would be charged, without writing anything: the lines are
 * merged per product, priced from the database, the coupon is checked against the server-side
 * subtotal, and shipping and tax come from the admin Settings. createOrder and quoteOrder both
 * use it, so the checkout can show the amount the order will be charged.
 * Throws an error with a `status` (400 or 404) and, for a coupon problem, `field: 'couponCode'`.
 */
const priceCart = async ({ items, couponCode, customer = {} }) => {
  // One line per product, so two lines of the same piece cannot each pass the stock check
  const lines = mergeOrderLines(items);

  const products = await Product.find({ _id: { $in: lines.map((line) => line.product) } }).lean();
  const productsById = new Map(products.map((product) => [product._id.toString(), product]));

  // Price every line from the database; prices sent by the client are ignored
  let subtotal = 0;
  const orderItems = [];
  for (const line of lines) {
    const product = productsById.get(line.product);
    if (!product) {
      throw httpError(404, `Product not found: ${line.product}`);
    }
    if (!product.isActive) {
      throw httpError(400, `${product.name} is no longer available`);
    }
    if (product.stock < line.quantity) {
      throw httpError(400, stockShortMessage(product.name, product.stock));
    }

    // Calculate final price (after discount)
    const finalPrice = roundMoney(
      product.discount > 0 ? product.price - (product.price * product.discount) / 100 : product.price
    );
    const itemSubtotal = roundMoney(finalPrice * line.quantity);
    subtotal = roundMoney(subtotal + itemSubtotal);
    line.name = product.name;

    orderItems.push({
      product: product._id,
      name: product.name,
      image: product.images?.[0]?.url || '',
      price: finalPrice,
      quantity: line.quantity,
      subtotal: itemSubtotal,
    });
  }

  // Coupon: same rules as POST /coupons/validate, applied to the server-side subtotal
  let coupon = null;
  let discount = 0;
  if (couponCode !== undefined && couponCode !== null && couponCode !== '') {
    try {
      const result = await evaluateCoupon(couponCode, subtotal, new Date(), customer);
      coupon = result.coupon;
      discount = result.discountAmount;
    } catch (error) {
      if (error.name !== 'CouponError') throw error;
      // An unusable coupon is a bad request here, whatever validate would answer
      throw Object.assign(httpError(400, error.message), { field: 'couponCode' });
    }
  }

  const rules = await loadPricingRules();
  const { shippingCharge, tax, totalAmount } = priceOrder({ subtotal, discount }, rules);
  return { lines, orderItems, subtotal, coupon, discount, rules, shippingCharge, tax, totalAmount };
};

// @desc    Get user's orders
// @route   GET /api/orders/my-orders
// @access  Private
const getMyOrders = async (req, res, next) => {
  try {
    const { status } = req.query;
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 10 });

    const query = { user: req.user.id };

    if (typeof status === 'string' && status) {
      query.orderStatus = status;
    }

    const orders = await Order.find(query)
      .sort({ createdAt: -1 })
      .limit(limit)
      .skip(skip);

    const total = await Order.countDocuments(query);

    res.status(200).json({
      success: true,
      data: {
        orders: orders.map(toCustomerOrder),
        pagination: {
          total,
          page,
          pages: Math.ceil(total / limit),
          limit,
        },
      },
    });
  } catch (error) {
    logger.error('Error fetching user orders:', error);
    next(error);
  }
};

// @desc    Create new order
// @route   POST /api/orders
// @access  Private
const createOrder = async (req, res, next) => {
  try {
    const {
      items,
      shippingAddress,
      paymentMethod,
      couponCode,
    } = req.body;

    // Check if user email is verified
    if (!req.user.isVerified) {
      return res.status(403).json({
        success: false,
        message: 'Please verify your email address before placing an order. Check your inbox for the verification link.',
      });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No order items provided',
      });
    }

    // Every pending order holds stock: a cap stops one account tying up the shop's pieces
    const openOrders = await Order.countDocuments({
      user: req.user._id,
      orderStatus: 'pending',
      paymentStatus: 'pending',
    });
    if (openOrders >= MAX_OPEN_ORDERS_PER_USER) {
      return res.status(429).json({
        success: false,
        message: `You have ${openOrders} orders waiting to be confirmed or paid. Please complete or wait for those before placing another.`,
      });
    }

    // Per-customer coupon limits: the account and its email; the order's phone is recorded
    const customer = couponCustomer({ userId: req.user._id, email: req.user.email, phone: shippingAddress?.phone });
    const { lines, orderItems, subtotal, coupon, discount, rules, shippingCharge, tax, totalAmount } =
      await priceCart({ items, couponCode, customer });

    if (paymentMethod === 'cod') {
      const refusal = codRefusal(totalAmount, rules);
      if (refusal) {
        return res.status(400).json({ success: false, message: refusal });
      }
    }

    // With Shiprocket set up: a courier must deliver to the PIN code (and take COD for a COD order)
    const undeliverable = await deliveryRefusal({ pincode: shippingAddress.pincode, lines, paymentMethod });
    if (undeliverable) {
      return res.status(400).json({ success: false, message: undeliverable });
    }

    // Take the stock, then the coupon use, then save; undo the earlier steps if a later one fails
    const reserved = await reserveStock(lines);
    let couponRedeemed = false;
    let couponKeys;
    let order;
    try {
      if (coupon) {
        ({ redeemed: couponRedeemed, keys: couponKeys } = await redeemCoupon(coupon, customer));
        if (!couponRedeemed) {
          throw httpError(400, 'This coupon can no longer be used');
        }
      }

      order = await createWithUniqueOrderNumber({
        user: req.user.id,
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

      // The cap was checked before; parallel requests may all have passed it. Count again now
      // that this order exists: if it is beyond the cap among this customer's open orders (in
      // creation order), it is removed and its stock and coupon given back below.
      const openBefore = await Order.countDocuments({
        user: req.user._id,
        orderStatus: 'pending',
        paymentStatus: 'pending',
        _id: { $lte: order._id },
      });
      if (openBefore > MAX_OPEN_ORDERS_PER_USER) {
        await Order.deleteOne({ _id: order._id });
        throw httpError(429, 'You have several orders waiting to be confirmed or paid. Please complete or wait for those before placing another.');
      }
    } catch (error) {
      await restoreStock(reserved);
      if (couponRedeemed) {
        await releaseCoupon(coupon._id, couponKeys).catch((releaseError) =>
          logger.error(`Coupon ${coupon.code} use could not be released: ${releaseError.message}`)
        );
      }
      throw error;
    }

    // Populate order items for the response and the email template
    await order.populate('items.product', 'name images');

    // Send order confirmation email without making the customer wait for the mail server
    const emailOrder = {
      ...order.toObject(),
      itemsPrice: subtotal,
      shippingPrice: shippingCharge,
      taxPrice: tax,
      discountAmount: discount,
    };
    runInBackground('Order confirmation email', () =>
      sendOrderConfirmation(emailOrder, { email: req.user.email, name: req.user.fullName })
    );

    res.status(201).json({
      success: true,
      message: 'Order created successfully',
      data: { order },
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    logger.error('Error creating order:', error);
    next(error);
  }
};

// @desc    Price a cart without placing an order: what POST /orders would charge
// @route   POST /api/orders/quote
// @access  Private
// Request:  { items: [{ product, quantity }], couponCode?, paymentMethod? }
// Response: 200 { success, data: { items, subtotal, discount, couponCode, shippingCharge, tax,
//           totalAmount, cod: { available, reason } } }
// Errors:   400 (stock, inactive product, unusable coupon: errors[0].field 'couponCode'), 404 (no such product)
const quoteOrder = async (req, res, next) => {
  try {
    const { items, couponCode } = req.body;
    const customer = couponCustomer({ userId: req.user._id, email: req.user.email });
    const priced = await priceCart({ items, couponCode, customer });
    res.status(200).json({ success: true, data: quoteBody(priced) });
  } catch (error) {
    if (error.status) return res.status(error.status).json(quoteErrorBody(error));
    logger.error('Error quoting order:', error);
    next(error);
  }
};

/** The answer to a quote: what the order would be charged (signed-in and guest quotes alike). */
const quoteBody = ({ orderItems, subtotal, coupon, discount, rules, shippingCharge, tax, totalAmount }) => {
  const refusal = codRefusal(totalAmount, rules);
  return {
    items: orderItems.map(({ product, name, price, quantity, subtotal: lineTotal }) => ({
      product,
      name,
      price,
      quantity,
      subtotal: lineTotal,
    })),
    subtotal,
    discount,
    couponCode: coupon ? coupon.code : null,
    shippingCharge,
    tax,
    totalAmount,
    cod: { available: refusal === null, reason: refusal },
  };
};

/** The body of a refused quote; a coupon problem names its field. */
const quoteErrorBody = (error) => {
  const body = { success: false, message: error.message };
  if (error.field) body.errors = [{ field: error.field, message: error.message }];
  return body;
};

// @desc    Update order status
// @route   PUT /api/orders/:id/status
// @access  Private/Admin
const updateOrderStatus = async (req, res, next) => {
  try {
    const { status, note } = req.body;

    if (!Object.hasOwn(ORDER_TRANSITIONS, status)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid order status',
      });
    }

    const order = await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found',
      });
    }

    const from = order.orderStatus;
    if (!canMoveOrder(order, status)) {
      return res.status(400).json({
        success: false,
        message:
          from === status
            ? `Order is already ${status}`
            : `Cannot change an order from ${from} to ${status}`,
      });
    }
    const unpaid = fulfilmentRefusal(order, status);
    if (unpaid) {
      return res.status(409).json({ success: false, message: unpaid });
    }

    // An order with a Shiprocket shipment: its shipment is cancelled first, while the courier
    // does not have the parcel yet (a parcel that came back, RTO delivered, needs nothing)
    if (status === 'cancelled' && hasActiveShipment(order)) {
      const blocked = shipmentBlocksCancel(order);
      if (blocked) return res.status(409).json({ success: false, message: blocked });
      if (order.shipment.status !== 'rto_delivered') {
        try {
          await cancelShipment(order._id);
        } catch (error) {
          if (!error.status) throw error;
          return res.status(error.status).json({ success: false, message: `The order was not cancelled: ${error.message}` });
        }
      }
    }

    // A cancel must not cross a shipment being booked: the write below is conditional on the
    // shipment as read here (none, or this version and status) and on no shipment action holding
    // the order's lock; an action that starts after it is refused by the cancelled status
    let shipmentGuard = {};
    if (status === 'cancelled') {
      const latest = await Order.findById(order._id).select('shipment.version shipment.status');
      if (latest?.shipment && !['cancelled', 'rto_delivered'].includes(latest.shipment.status)) {
        return res.status(409).json({ success: false, message: 'A shipment was just booked for this order. Reload it and try again.' });
      }
      const lockFreeAt = new Date();
      shipmentGuard = {
        ...(latest?.shipment
          ? { 'shipment.version': latest.shipment.version, 'shipment.status': latest.shipment.status }
          : { shipment: { $exists: false } }),
        $or: [{ shipmentLockUntil: { $exists: false } }, { shipmentLockUntil: null }, { shipmentLockUntil: { $lt: lockFreeAt } }],
      };
    }

    const now = new Date();
    const set = { orderStatus: status };
    if (status === 'delivered') {
      set.deliveredAt = now;
      // Cash is collected on delivery; an online payment is marked paid only by its verification
      if (order.paymentMethod === 'cod') set.paymentStatus = 'completed';
    } else if (status === 'cancelled') {
      set.cancelledAt = now;
      set.cancellationReason = note;
    }

    // Conditional on the status read above: of two concurrent requests only one moves the order,
    // so a double-clicked cancel restores the stock once
    // Also conditional on the payment status read above, so the paid check cannot go stale
    const updated = await Order.findOneAndUpdate(
      { _id: order._id, orderStatus: from, paymentStatus: order.paymentStatus, ...shipmentGuard },
      {
        $set: set,
        $push: {
          statusHistory: { status, timestamp: now, note: note || `Status updated to ${status}` },
        },
      },
      { returnDocument: 'after' }
    );

    if (!updated) {
      return res.status(409).json({
        success: false,
        message: 'The order was changed by someone else. Reload it and try again.',
      });
    }

    if (status === 'cancelled') {
      await releaseCancelledOrder(updated);
    }

    // Settings may ask for the Shiprocket shipment to be booked as soon as an order is confirmed
    if (status === 'confirmed') {
      runInBackground(`Automatic Shiprocket shipment for order ${updated.orderNumber}`, () => autoShipOnConfirm(updated._id));
    }

    // Send shipping update email when order is shipped or delivered
    if (status === 'shipped' || status === 'delivered') {
      runInBackground('Shipping update email', async () => {
        await updated.populate('user', 'email fullName');
        // A guest order (not linked to an account) goes to the email the guest gave
        const to = updated.user
          ? { email: updated.user.email, name: updated.user.fullName }
          : updated.guest?.email
            ? { email: updated.guest.email, name: updated.guest.name || updated.shippingAddress?.fullName }
            : null;
        if (!to) return;
        await sendShippingUpdate(
          updated,
          to,
          updated.trackingNumber ? { carrier: updated.courier, trackingNumber: updated.trackingNumber } : null
        );
      });
    }

    res.status(200).json({
      success: true,
      message: 'Order status updated successfully',
      data: { order: updated },
    });
  } catch (error) {
    logger.error('Error updating order status:', error);
    next(error);
  }
};

// @desc    Update payment status
// @route   PUT /api/orders/:id/payment
// @access  Private/Admin
const updatePaymentStatus = async (req, res, next) => {
  try {
    // Only the status: paymentDetails holds the Razorpay order, amount and payment ids a payment
    // is verified against, and only the payment flow (paymentController) writes them
    const { paymentStatus } = req.body;

    const order = await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found',
      });
    }

    // An online payment's status comes from Razorpay. Overriding it by hand (a payment seen in
    // the Razorpay dashboard that never reached the shop) is for an admin, and is recorded
    if (order.paymentMethod === 'razorpay' && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Only an admin can change the payment status of an online payment',
      });
    }

    const from = order.paymentStatus;
    const now = new Date();
    const updated = await Order.findOneAndUpdate(
      { _id: order._id, paymentStatus: from },
      {
        $set: { paymentStatus, ...(paymentStatus === 'completed' && !order.paidAt ? { paidAt: now } : {}) },
        $push: {
          statusHistory: {
            status: order.orderStatus,
            timestamp: now,
            note: `Payment marked ${paymentStatus} by hand (was ${from}) by ${req.user.role} ${req.user._id}`,
          },
        },
      },
      { returnDocument: 'after' }
    );
    if (!updated) {
      return res.status(409).json({
        success: false,
        message: 'The order was changed by someone else. Reload it and try again.',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Payment status updated successfully',
      data: { order: updated },
    });
  } catch (error) {
    logger.error('Error updating payment status:', error);
    next(error);
  }
};

// @desc    Add tracking information
// @route   PUT /api/orders/:id/tracking
// @access  Private/Admin
const addTrackingInfo = async (req, res, next) => {
  try {
    const { trackingNumber, courier, estimatedDelivery } = req.body;

    const order = await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found',
      });
    }

    // A Shiprocket shipment keeps its own AWB and courier: typing another would contradict it
    if (hasActiveShipment(order)) {
      return res.status(409).json({
        success: false,
        message: 'This order is shipped through Shiprocket: its tracking comes from there. Cancel that shipment first to enter tracking by hand.',
      });
    }

    // Adding tracking ships the order, so it follows the same transition rules
    if (order.orderStatus !== 'shipped' && !canTransition(order.orderStatus, 'shipped')) {
      return res.status(400).json({
        success: false,
        message: `Cannot ship an order that is ${order.orderStatus}`,
      });
    }
    const unpaid = fulfilmentRefusal(order, 'shipped');
    if (unpaid) {
      return res.status(409).json({ success: false, message: unpaid });
    }

    const from = order.orderStatus;
    const set = { trackingNumber, courier, orderStatus: 'shipped' };
    if (estimatedDelivery !== undefined) set.estimatedDelivery = estimatedDelivery;
    const update = { $set: set };
    if (from !== 'shipped') {
      update.$push = { statusHistory: { status: 'shipped', timestamp: new Date(), note: `Shipped with ${courier}` } };
    }

    // Conditional on the status read above, like updateOrderStatus: an order cancelled in the
    // meantime (its stock already given back) is never shipped
    const updated = await Order.findOneAndUpdate({ _id: order._id, orderStatus: from, paymentStatus: order.paymentStatus }, update, {
      returnDocument: 'after',
      runValidators: true,
    });

    if (!updated) {
      return res.status(409).json({
        success: false,
        message: 'The order was changed by someone else. Reload it and try again.',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Tracking information added successfully',
      data: { order: updated },
    });
  } catch (error) {
    logger.error('Error adding tracking info:', error);
    next(error);
  }
};

// @desc    Email a guest order's private link to the guest's email again (Admin panel)
// @route   POST /api/orders/:id/guest-link
// @access  Private/Admin
// Response: 200 { success, message } once the email is sent. The link (its token) is never in the
//           answer: only the order's own email receives it.
// Errors:   400 (not a guest order), 404, 502 (mail failed), 503 (mail not configured)
const resendGuestLink = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id).select('orderNumber guest shippingAddress');
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
    if (!order.guest?.email) {
      return res.status(400).json({ success: false, message: 'This order was placed with an account: the customer sees it there.' });
    }
    if (!isMailConfigured()) {
      logger.error(`Guest order link for ${order.orderNumber} NOT sent: mail is not configured (EMAIL_HOST, EMAIL_USER, EMAIL_PASS)`);
      return res.status(503).json({ success: false, message: 'Email is not configured on the server, so the link cannot be sent.' });
    }
    const token = await addGuestLink(order._id);
    if (!token) return res.status(409).json({ success: false, message: 'The order changed meanwhile. Reload it and try again.' });
    try {
      await sendGuestOrderLink(order, { email: order.guest.email, name: order.guest.name }, guestOrderLink(order._id, token));
    } catch (error) {
      logger.error(`Guest order link for ${order.orderNumber} could not be emailed: ${error.message}`);
      return res.status(502).json({ success: false, message: 'The email could not be sent. Please try again later.' });
    }
    logger.info(`Guest order link for ${order.orderNumber} sent again by ${req.user.role} ${req.user._id}`);
    res.status(200).json({ success: true, message: 'The order link was emailed to the customer.' });
  } catch (error) {
    next(error);
  }
};

// @desc    Get order statistics (Admin)
// @route   GET /api/orders/stats
// @access  Private/Admin
const getOrderStats = async (req, res, next) => {
  try {
    const totalOrders = await Order.countDocuments();
    const pendingOrders = await Order.countDocuments({ orderStatus: 'pending' });
    const processingOrders = await Order.countDocuments({ orderStatus: 'processing' });
    const shippedOrders = await Order.countDocuments({ orderStatus: 'shipped' });
    const deliveredOrders = await Order.countDocuments({ orderStatus: 'delivered' });
    const cancelledOrders = await Order.countDocuments({ orderStatus: 'cancelled' });

    // Calculate total revenue
    const revenueResult = await Order.aggregate([
      { $match: { paymentStatus: 'completed' } },
      { $group: { _id: null, totalRevenue: { $sum: '$totalAmount' } } },
    ]);
    const totalRevenue = revenueResult[0]?.totalRevenue || 0;

    // Average order value
    const avgOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;

    // Recent orders
    const recentOrders = await Order.find()
      .sort({ createdAt: -1 })
      .limit(5)
      .populate('user', 'fullName email');

    res.status(200).json({
      success: true,
      data: {
        totalOrders,
        pendingOrders,
        processingOrders,
        shippedOrders,
        deliveredOrders,
        cancelledOrders,
        totalRevenue,
        avgOrderValue,
        recentOrders,
      },
    });
  } catch (error) {
    logger.error('Error fetching order stats:', error);
    next(error);
  }
};

module.exports = {
  ORDER_TRANSITIONS,
  MAX_OPEN_ORDERS_PER_USER,
  httpError,
  priceCart,
  quoteBody,
  quoteErrorBody,
  reserveStock,
  restoreStock,
  createWithUniqueOrderNumber,
  resendGuestLink,
  expireUnpaidOrders,
  getOrders,
  getOrder,
  getMyOrders,
  createOrder,
  quoteOrder,
  updateOrderStatus,
  updatePaymentStatus,
  addTrackingInfo,
  getOrderStats,
};
