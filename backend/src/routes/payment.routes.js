const express = require('express');
const router = express.Router();
const { param } = require('express-validator');
const { protect } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');
const {
  createOrder,
  verifyPayment,
  getPaymentStatus,
  handleWebhook,
} = require('../controllers/paymentController');

// @route   POST /api/payment/create-order
// @desc    Create a Razorpay order for one of the caller's own orders (see paymentController.js)
// @access  Private
router.post('/create-order', protect, createOrder);

// @route   POST /api/payment/verify
// @desc    Verify Razorpay payment signature
// @access  Private
router.post('/verify', protect, verifyPayment);

// @route   GET /api/payment/status/:orderId
// @desc    Get payment status for an order
// @access  Private
router.get(
  '/status/:orderId',
  protect,
  [param('orderId').isMongoId().withMessage('Invalid order ID')],
  validate,
  getPaymentStatus
);

// @route   POST /api/payment/webhook
// @desc    Handle Razorpay webhooks
// @access  Public (signature verified over the raw body, which app.js keeps for this route)
router.post('/webhook', handleWebhook);

module.exports = router;
