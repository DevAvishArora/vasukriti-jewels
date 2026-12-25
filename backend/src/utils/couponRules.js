const Coupon = require('../models/Coupon');
const CouponRedemption = require('../models/CouponRedemption');
const { roundMoney } = require('./money');

/** A coupon the request cannot use; `status` is the HTTP status to answer with. */
class CouponError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'CouponError';
    this.status = status;
  }
}

/** The discount a coupon gives on an amount, never more than the amount itself. */
const computeDiscount = (coupon, orderAmount) => {
  let discount = 0;
  if (coupon.discountType === 'percentage') {
    discount = (orderAmount * coupon.discountValue) / 100;
    if (coupon.maximumDiscount && discount > coupon.maximumDiscount) {
      discount = coupon.maximumDiscount;
    }
  } else {
    discount = coupon.discountValue;
  }
  return roundMoney(Math.min(Math.max(discount, 0), orderAmount));
};

/**
 * Looks up a coupon code and checks it can be used on an order of `orderAmount`
 * (active, inside its dates, under its usage limit and the customer's own limit, minimum order met).
 * The same rules serve POST /coupons/validate and order creation.
 * Usage is only checked here; redeemCoupon counts it atomically when an order is placed.
 * @returns {Promise<{ coupon: object, discountAmount: number }>}
 * @throws {CouponError}
 */
const evaluateCoupon = async (code, orderAmount, now = new Date(), { userId } = {}) => {
  if (typeof code !== 'string' || !code.trim()) {
    throw new CouponError('Coupon code must be a non-empty string');
  }
  const coupon = await Coupon.findOne({ code: code.trim().toUpperCase() });
  if (!coupon) {
    throw new CouponError('Invalid coupon code', 404);
  }
  if (!coupon.isActive) {
    throw new CouponError('This coupon is not active');
  }
  if (coupon.validFrom && coupon.validFrom > now) {
    throw new CouponError('This coupon is not yet valid');
  }
  if (coupon.validUntil < now) {
    throw new CouponError('This coupon has expired');
  }
  if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) {
    throw new CouponError('This coupon has reached its usage limit');
  }
  if (coupon.usageLimitPerUser && userId) {
    const used = await CouponRedemption.findOne({ coupon: coupon._id, user: userId }).select('count').lean();
    if (used && used.count >= coupon.usageLimitPerUser) {
      throw new CouponError(
        coupon.usageLimitPerUser === 1
          ? 'You have already used this coupon'
          : `You have already used this coupon ${coupon.usageLimitPerUser} times`
      );
    }
  }
  if (orderAmount < (coupon.minimumOrderValue || 0)) {
    throw new CouponError(`Minimum order amount of ₹${coupon.minimumOrderValue} required`);
  }
  return { coupon, discountAmount: computeDiscount(coupon, orderAmount) };
};

/**
 * Counts one use of a coupon by a customer, only if it is still active, under its usage limit and
 * under the customer's own limit. Each check and its increment are one database operation, so two
 * orders (from anyone, or from the same customer in two tabs) cannot both take the last use.
 * @param {object} coupon the coupon document evaluateCoupon returned
 * @param {unknown} userId
 * @returns {Promise<boolean>} false when the coupon can no longer be used
 */
const redeemCoupon = async (coupon, userId) => {
  const updated = await Coupon.findOneAndUpdate(
    {
      _id: coupon._id,
      isActive: true,
      $or: [{ usageLimit: null }, { $expr: { $lt: ['$usedCount', '$usageLimit'] } }],
    },
    { $inc: { usedCount: 1 } },
    { returnDocument: 'after' }
  );
  if (!updated) return false;

  // Every use is counted per customer, limit or not, so a limit set later and the uses given back
  // on cancel always agree with what the customer really used
  const limit = updated.usageLimitPerUser;
  try {
    // With a limit this matches only while under it; otherwise the upsert's insert hits the
    // unique (coupon, user) index and the use is refused
    await CouponRedemption.findOneAndUpdate(
      { coupon: coupon._id, user: userId, ...(limit ? { count: { $lt: limit } } : {}) },
      { $inc: { count: 1 } },
      { upsert: true, returnDocument: 'after' }
    );
    return true;
  } catch (error) {
    await Coupon.updateOne({ _id: coupon._id, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } });
    if (error?.code === 11000 && limit) return false;
    throw error;
  }
};

/** Gives back one use of a coupon: after an order that redeemed it failed to save, or was cancelled. */
const releaseCoupon = async (couponId, userId) => {
  await Coupon.updateOne({ _id: couponId, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } });
  if (userId) {
    await CouponRedemption.updateOne({ coupon: couponId, user: userId, count: { $gt: 0 } }, { $inc: { count: -1 } });
  }
};

module.exports = { CouponError, computeDiscount, evaluateCoupon, redeemCoupon, releaseCoupon };
