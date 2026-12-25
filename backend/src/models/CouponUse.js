const mongoose = require('mongoose');

/**
 * How many times one customer key has used one coupon, for per-customer limits beyond the
 * account id (CouponRedemption): 'email:<normalised email>' and 'phone:<E.164>'. A guest has no
 * account, so a "once per customer" coupon counts the guest's email and phone; a signed-in
 * customer counts their account (as before) and their email, and records their order phone.
 * The unique (coupon, key) index makes counting a use one atomic operation (utils/couponRules.js).
 */
const couponUseSchema = new mongoose.Schema(
  {
    coupon: { type: mongoose.Schema.Types.ObjectId, ref: 'Coupon', required: true },
    key: { type: String, required: true },
    count: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

couponUseSchema.index({ coupon: 1, key: 1 }, { unique: true });

module.exports = mongoose.model('CouponUse', couponUseSchema);
