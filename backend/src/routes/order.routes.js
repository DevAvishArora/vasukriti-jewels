const express = require('express');
const router = express.Router();
const {
  getOrders,
  getOrder,
  getMyOrders,
  createOrder,
  updateOrderStatus,
  updatePaymentStatus,
  addTrackingInfo,
  getOrderStats,
} = require('../controllers/orderController');
const { protect, admin } = require('../middleware/auth.middleware');
const { body, param } = require('express-validator');
const { validate } = require('../middleware/validate.middleware');
const { ORDER_TRANSITIONS } = require('../controllers/orderController');

const validateOrderId = [param('id').isMongoId().withMessage('Invalid order ID')];

// Public routes
router.post(
  '/',
  protect,
  [
    body('items')
      .isArray({ min: 1, max: 50 })
      .withMessage('Order must have between 1 and 50 items'),
    body('items.*.product').isMongoId().withMessage('Invalid product ID'),
    // Whole numbers only: '1.5' or 1.5 is refused, not rounded
    body('items.*.quantity')
      .isInt({ min: 1, max: 100 })
      .withMessage('Quantity must be a whole number between 1 and 100')
      .toInt(),
    body('shippingAddress').isObject().withMessage('Shipping address is required'),
    body('shippingAddress.fullName').trim().notEmpty().withMessage('Full name is required'),
    body('shippingAddress.phone').trim().notEmpty().withMessage('Phone is required'),
    body('shippingAddress.addressLine1').trim().notEmpty().withMessage('Address is required'),
    body('shippingAddress.city').trim().notEmpty().withMessage('City is required'),
    body('shippingAddress.state').trim().notEmpty().withMessage('State is required'),
    body('shippingAddress.pincode').trim().notEmpty().withMessage('Pincode is required'),
    body('paymentMethod')
      .isIn(['razorpay', 'cod'])
      .withMessage('Payment method must be razorpay or cod'),
    body('couponCode')
      .optional({ values: 'falsy' })
      .isString()
      .withMessage('Coupon code must be text')
      .trim()
      .isLength({ max: 50 })
      .withMessage('Coupon code is too long'),
  ],
  validate,
  createOrder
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
