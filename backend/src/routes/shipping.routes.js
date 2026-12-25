/**
 * Shipping through Shiprocket (controllers/shippingController.js): the admin panel's shipment
 * actions, Shiprocket's tracking webhook and the shoppers' delivery check.
 */
const express = require('express');
const { body, param } = require('express-validator');
const { protect, admin } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');
const { requireJson } = require('../middleware/requireJson.middleware');
const { deliveryCheckLimiter, shippingWebhookLimiter } = require('../middleware/rateLimit.middleware');
const {
  getShippingStatus,
  createShipment,
  listCouriers,
  continueShipment,
  refreshShipment,
  cancelShipment,
  syncShipments,
  handleWebhook,
  serviceability,
} = require('../controllers/shippingController');

const router = express.Router();

const orderId = [param('id').isMongoId().withMessage('Invalid order ID')];

// Shiprocket's tracking updates: the token is checked in the controller (constant time)
router.post('/webhook', shippingWebhookLimiter, requireJson, handleWebhook);

// "Do you deliver to my PIN code?": public, JSON only, so a cross-site form cannot use it
router.post(
  '/serviceability',
  deliveryCheckLimiter,
  requireJson,
  [
    body('pincode')
      .isString()
      .withMessage('Please enter a valid 6-digit PIN code')
      .bail()
      .trim()
      .matches(/^[1-9]\d{5}$/)
      .withMessage('Please enter a valid 6-digit PIN code'),
    body('items').optional().isArray({ max: 50 }).withMessage('Too many pieces'),
    body('items.*.product').isMongoId().withMessage('Invalid product'),
    body('items.*.quantity').isInt({ min: 1, max: 100 }).withMessage('Invalid quantity').toInt(),
  ],
  validate,
  serviceability
);

// Admin panel: admin and staff, who run orders
router.get('/status', protect, admin, getShippingStatus);
router.post('/sync', protect, admin, syncShipments);
router.post('/orders/:id/shipment', protect, admin, orderId, validate, createShipment);
router.get('/orders/:id/couriers', protect, admin, orderId, validate, listCouriers);
router.post(
  '/orders/:id/shipment/continue',
  protect,
  admin,
  [...orderId, body('courierId').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('Invalid courier').toInt()],
  validate,
  continueShipment
);
router.post('/orders/:id/shipment/refresh', protect, admin, orderId, validate, refreshShipment);
router.post('/orders/:id/shipment/cancel', protect, admin, orderId, validate, cancelShipment);

module.exports = router;
