/**
 * express-validator chains for an order: its lines, coupon, shipping address and payment method.
 * Shared by the signed-in routes (routes/order.routes.js) and guest checkout (routes/guest.routes.js),
 * so a guest order is checked exactly like a signed-in one. Factories, because a chain is mutable
 * and each route needs its own.
 */
const { body } = require('express-validator');
const { phoneField, pincodeField } = require('./contactFields');

/** The order lines and the coupon code. */
const orderLineFields = () => [
  body('items')
    .isArray({ min: 1, max: 50 })
    .withMessage('Order must have between 1 and 50 items'),
  body('items.*.product').isMongoId().withMessage('Invalid product ID'),
  // Whole numbers only: '1.5' or 1.5 is refused, not rounded
  body('items.*.quantity')
    .isInt({ min: 1, max: 100 })
    .withMessage('Quantity must be a whole number between 1 and 100')
    .toInt(),
  body('couponCode')
    .optional({ values: 'falsy' })
    .isString()
    .withMessage('Coupon code must be text')
    .trim()
    .isLength({ max: 50 })
    .withMessage('Coupon code is too long'),
];

/** The shipping address; the phone is stored as E.164 (old 10-digit numbers are accepted). */
const shippingAddressFields = () => [
  body('shippingAddress').isObject().withMessage('Shipping address is required'),
  body('shippingAddress.fullName').trim().notEmpty().withMessage('Full name is required'),
  phoneField('shippingAddress.phone'),
  body('shippingAddress.addressLine1').trim().notEmpty().withMessage('Address is required'),
  body('shippingAddress.city').trim().notEmpty().withMessage('City is required'),
  body('shippingAddress.state').trim().notEmpty().withMessage('State is required'),
  pincodeField('shippingAddress.pincode'),
];

const paymentMethodField = () =>
  body('paymentMethod').isIn(['razorpay', 'cod']).withMessage('Payment method must be razorpay or cod');

/**
 * A customer email, checked and normalised exactly as registration does (routes/auth.routes.js),
 * so a guest order's email and an account's email compare like with like.
 */
const customerEmailField = (field = 'email') =>
  body(field)
    .isString()
    .withMessage('Email is required')
    .bail()
    .trim()
    .notEmpty()
    .withMessage('Email is required')
    .bail()
    .isEmail()
    .withMessage('Please provide a valid email')
    .bail()
    .isLength({ max: 254 })
    .withMessage('Please provide a valid email')
    .normalizeEmail();

module.exports = { orderLineFields, shippingAddressFields, paymentMethodField, customerEmailField };
