/**
 * Guest checkout and guest order links (controllers/guestOrderController.js, and the guest payment
 * steps in controllers/paymentController.js). No login: every route takes JSON only, and every
 * route that touches an existing order needs its id AND its private-link token.
 */
const express = require('express');
const { body } = require('express-validator');
const { validate } = require('../middleware/validate.middleware');
const { requireJson } = require('../middleware/requireJson.middleware');
const {
  guestOrderLimiter,
  guestLinkLimiter,
  findOrderLimiter,
  findOrderEmailLimiter,
} = require('../middleware/rateLimit.middleware');
const {
  orderLineFields,
  shippingAddressFields,
  paymentMethodField,
  customerEmailField,
} = require('../validators/orderFields');
const { quoteGuestOrder, createGuestOrder, viewGuestOrder, findGuestOrder } = require('../controllers/guestOrderController');
const { createGuestOrderPayment, verifyGuestOrderPayment } = require('../controllers/paymentController');

const router = express.Router();

router.use(requireJson);

/** The order id and private-link token every guest order route needs (checked in utils/guestAccess.js). */
const linkFields = () => [
  body('orderId').isMongoId().withMessage('This order link is incomplete'),
  body('token').isString().withMessage('This order link is incomplete').isLength({ min: 1, max: 100 }),
];

// What POST /orders would charge; writes nothing
router.post(
  '/orders/quote',
  [
    ...orderLineFields(),
    customerEmailField('email').optional({ values: 'falsy' }),
    body('phone').optional({ values: 'falsy' }).isString().isLength({ max: 30 }),
  ],
  validate,
  quoteGuestOrder
);

router.post(
  '/orders',
  guestOrderLimiter,
  [...orderLineFields(), ...shippingAddressFields(), paymentMethodField(), customerEmailField('email')],
  validate,
  createGuestOrder
);

router.post('/orders/view', guestLinkLimiter, linkFields(), validate, viewGuestOrder);

router.post(
  '/orders/find',
  findOrderLimiter,
  [
    customerEmailField('email'),
    body('orderNumber')
      .isString()
      .withMessage('Order number is required')
      .bail()
      .trim()
      .toUpperCase()
      .matches(/^[A-Z0-9-]{4,40}$/)
      .withMessage('Please check the order number'),
  ],
  validate,
  findOrderEmailLimiter,
  findGuestOrder
);

router.post('/payment/create-order', guestLinkLimiter, linkFields(), validate, createGuestOrderPayment);
router.post('/payment/verify', guestLinkLimiter, linkFields(), validate, verifyGuestOrderPayment);

module.exports = router;
