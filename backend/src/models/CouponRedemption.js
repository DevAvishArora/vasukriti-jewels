const mongoose = require('mongoose');

/**
 * How many times one customer has used one coupon, for coupons with a per-customer limit.
 * The unique (coupon, user) index makes counting a use one atomic operation (utils/couponRules.js).
 */
const couponRedemptionSchema = new mongoose.Schema(
  {
    coupon: { type: mongoose.Schema.Types.ObjectId, ref: 'Coupon', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    count: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

couponRedemptionSchema.index({ coupon: 1, user: 1 }, { unique: true });

module.exports = mongoose.model('CouponRedemption', couponRedemptionSchema);
