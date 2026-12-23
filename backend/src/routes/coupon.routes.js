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
const { body } = require('express-validator');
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

// Public route for validating coupons
router.post('/validate', protect, validateCouponRequest, validate, validateCoupon);

// Admin routes
router.use(protect);
router.use(admin);

router.get('/stats', getCouponStats);
router.route('/').get(getAllCoupons).post(createCoupon);
router
  .route('/:id')
  .get(getCouponById)
  .put(updateCoupon)
  .delete(deleteCoupon);
router.patch('/:id/toggle', toggleCouponStatus);

module.exports = router;
