const express = require('express');
const router = express.Router();
const {
  getOrders,
  getOrder,
  getMyOrders,
  createOrder,
  quoteOrder,
  updateOrderStatus,
  updatePaymentStatus,
  addTrackingInfo,
  getOrderStats,
  resendGuestLink,
} = require('../controllers/orderController');
const { protect, admin } = require('../middleware/auth.middleware');
const { body, param } = require('express-validator');
const { validate } = require('../middleware/validate.middleware');
const { orderLimiter } = require('../middleware/rateLimit.middleware');
const { orderLineFields, shippingAddressFields, paymentMethodField } = require('../validators/orderFields');
const { ORDER_TRANSITIONS } = require('../controllers/orderController');

const validateOrderId = [param('id').isMongoId().withMessage('Invalid order ID')];

const validateOrderLines = orderLineFields();

router.post(
  '/',
  protect,
  orderLimiter,
  [
    ...validateOrderLines,
    // Stored as E.164; the 10-digit numbers of addresses saved before that are accepted
    ...shippingAddressFields(),
    paymentMethodField(),
  ],
  validate,
  createOrder
);

// What POST / would charge for these items, coupon and payment method; writes nothing
router.post(
  '/quote',
  protect,
  [...validateOrderLines, paymentMethodField().optional({ values: 'falsy' })],
  validate,
  quoteOrder
);

router.get('/my-orders', protect, getMyOrders);
router.get('/stats', protect, admin, getOrderStats);

router.get(
  '/:id',
  protect,
  validateOrderId,
  validate,
  getOrder
);

// Admin routes
router.get('/', protect, admin, getOrders);

router.put(
  '/:id/status',
  protect,
  admin,
  [
    ...validateOrderId,
    body('status').isIn(Object.keys(ORDER_TRANSITIONS)).withMessage('Invalid status'),
    body('note').optional({ values: 'null' }).isString().isLength({ max: 500 }),
  ],
  validate,
  updateOrderStatus
);

router.put(
  '/:id/payment',
  protect,
  admin,
  [
    ...validateOrderId,
    body('paymentStatus')
      .isIn(['pending', 'completed', 'failed', 'refunded'])
      .withMessage('Invalid payment status'),
  ],
  validate,
  updatePaymentStatus
);

// Emails a guest order's private link to the guest's email again (never returns the link)
router.post('/:id/guest-link', protect, admin, validateOrderId, validate, resendGuestLink);

router.put(
  '/:id/tracking',
  protect,
  admin,
  [
    ...validateOrderId,
    body('trackingNumber').isString().trim().notEmpty().withMessage('Tracking number is required'),
    body('courier').isString().trim().notEmpty().withMessage('Courier is required'),
  ],
  validate,
  addTrackingInfo
);

module.exports = router;
