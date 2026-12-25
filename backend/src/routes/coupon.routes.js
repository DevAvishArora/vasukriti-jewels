const express = require('express');
const router = express.Router();
const {
  getAllCoupons,
  getCouponById,
  createCoupon,
  updateCoupon,
  deleteCoupon,
  toggleCouponStatus,
  validateCoupon,
  getCouponStats,
} = require('../controllers/couponController');
const { body, param } = require('express-validator');
const { protect, admin } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');

const validateCouponRequest = [
  body('code')
    .isString()
    .withMessage('Coupon code must be text')
    .trim()
    .notEmpty()
    .withMessage('Coupon code is required')
    .isLength({ max: 50 })
    .withMessage('Coupon code is too long'),
  body('orderAmount')
    .isFloat({ gt: 0 })
    .withMessage('Order amount must be a positive number')
    .toFloat(),
];

/**
 * The coupon form's fields. On create, code, discountType, discountValue and validUntil are
 * required; on update every field is optional. Empty numbers (null) mean "no limit".
 */
const couponFields = ({ create }) => {
  const required = (chain) => (create ? chain : chain.optional());
  return [
    required(body('code'))
      .isString()
      .withMessage('Coupon code must be text')
      .trim()
      .notEmpty()
      .withMessage('Coupon code is required')
      .isLength({ max: 50 })
      .withMessage('Coupon code is too long'),
    body('description').optional({ values: 'null' }).isString().withMessage('Description must be text'),
    required(body('discountType'))
      .isIn(['percentage', 'fixed'])
      .withMessage('Discount type must be percentage or fixed'),
    required(body('discountValue'))
      .isFloat({ gt: 0 })
      .withMessage('Discount value must be a positive number')
      .toFloat(),
    body(['minOrderAmount', 'maxDiscountAmount'])
      .optional({ values: 'null' })
      .isFloat({ min: 0 })
      .withMessage('Amounts must be zero or more')
      .toFloat(),
    body(['usageLimit', 'usageLimitPerUser'])
      .optional({ values: 'null' })
      .isInt({ min: 1 })
      .withMessage('Usage limits must be whole numbers of at least 1')
      .toInt(),
    body('validFrom').optional({ values: 'falsy' }).isISO8601().withMessage('Valid from must be a date'),
    required(body('validUntil')).isISO8601().withMessage('Valid until must be a date'),
    body('isActive').optional().isBoolean({ strict: true }).withMessage('isActive must be true or false'),
  ];
};

const validateCouponId = [param('id').isMongoId().withMessage('Invalid coupon ID')];

// Public route for validating coupons
router.post('/validate', protect, validateCouponRequest, validate, validateCoupon);

// Admin routes
router.use(protect);
router.use(admin);

router.get('/stats', getCouponStats);
router.route('/').get(getAllCoupons).post(couponFields({ create: true }), validate, createCoupon);
router
  .route('/:id')
  .get(validateCouponId, validate, getCouponById)
  .put(validateCouponId, couponFields({ create: false }), validate, updateCoupon)
  .delete(validateCouponId, validate, deleteCoupon);
router.patch('/:id/toggle', validateCouponId, validate, toggleCouponStatus);

module.exports = router;
