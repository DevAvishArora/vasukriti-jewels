const Coupon = require('../models/Coupon');
const CouponRedemption = require('../models/CouponRedemption');
const CouponUse = require('../models/CouponUse');
const { roundMoney } = require('./money');

/** A coupon the request cannot use; `status` is the HTTP status to answer with. */
class CouponError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'CouponError';
    this.status = status;
  }
}

/**
 * Who is using a coupon, for per-customer limits: an account id (counted in CouponRedemption, as
 * before guest checkout) and customer keys (counted in CouponUse). A key with `enforce` is
 * checked against the limit; one without is only recorded, so a guest who reuses it is caught.
 *   Guest:      email and phone, both enforced: switching one while keeping the other is refused.
 *   Signed in:  the account and its email, enforced (a guest order with the same email counts);
 *               the order's phone is recorded only, so a later guest with that phone is refused
 *               while signed-in customers are counted exactly as before.
 * @param {{ userId?: unknown, email?: string, phone?: string, guest?: boolean }} who
 * @returns {{ userId?: unknown, keys: Array<{ key: string, enforce: boolean }> }}
 */
const couponCustomer = ({ userId, email, phone, guest = false } = {}) => {
  const keys = [];
  if (typeof email === 'string' && email) keys.push({ key: `email:${email.trim().toLowerCase()}`, enforce: true });
  if (typeof phone === 'string' && phone) keys.push({ key: `phone:${phone.trim()}`, enforce: guest });
  return { userId: guest ? undefined : userId, keys };
};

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
const evaluateCoupon = async (code, orderAmount, now = new Date(), { userId, keys = [] } = {}) => {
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
  if (coupon.usageLimitPerUser) {
    const limit = coupon.usageLimitPerUser;
    const usedByAccount = userId
      ? await CouponRedemption.exists({ coupon: coupon._id, user: userId, count: { $gte: limit } })
      : null;
    const enforced = keys.filter((entry) => entry.enforce).map((entry) => entry.key);
    const usedByKey = enforced.length
      ? await CouponUse.exists({ coupon: coupon._id, key: { $in: enforced }, count: { $gte: limit } })
      : null;
    if (usedByAccount || usedByKey) {
      throw new CouponError(
        limit === 1 ? 'You have already used this coupon' : `You have already used this coupon ${limit} times`
      );
    }
  }
  if (orderAmount < (coupon.minimumOrderValue || 0)) {
    throw new CouponError(`Minimum order amount of ₹${coupon.minimumOrderValue} required`);
  }
  return { coupon, discountAmount: computeDiscount(coupon, orderAmount) };
};

/** A per-customer limit was reached while counting a use. */
class LimitReached extends Error {}

/**
 * Counts one use under one customer key. An enforced key matches only while under the limit, so
 * the upsert's insert then hits the unique (coupon, key) index and the use is refused. A key that
 * is only recorded always counts; two first uses at once may collide on the insert, so it retries.
 */
const countKeyUse = async (couponId, { key, enforce }, limit) => {
  const guarded = enforce && limit;
  for (let attempt = 0; ; attempt++) {
    try {
      await CouponUse.findOneAndUpdate(
        { coupon: couponId, key, ...(guarded ? { count: { $lt: limit } } : {}) },
        { $inc: { count: 1 } },
        { upsert: true }
      );
      return;
    } catch (error) {
      if (error?.code !== 11000) throw error;
      if (guarded) throw new LimitReached();
      if (attempt >= 2) throw error;
    }
  }
};

/**
 * Counts one use of a coupon by a customer, only if it is still active, under its usage limit and
 * under the customer's own limit (account and every enforced key). Each check and its increment are
 * one database operation, so two orders (from anyone, or from the same customer in two tabs) cannot
 * both take the last use; if any count is refused, every count already made is given back.
 * @param {object} coupon the coupon document evaluateCoupon returned
 * @param {unknown|{ userId?: unknown, keys?: Array<{ key: string, enforce: boolean }> }} customer
 *   couponCustomer()'s answer; a bare user id is read as { userId } (orders before guest checkout)
 * @returns {Promise<{ redeemed: boolean, keys: string[] }>} keys: what was counted, to store on the
 *   order for releaseCoupon (empty when not redeemed)
 */
const redeemCoupon = async (coupon, customer) => {
  const { userId, keys = [] } = isCustomer(customer) ? customer : { userId: customer };
  const updated = await Coupon.findOneAndUpdate(
    {
      _id: coupon._id,
      isActive: true,
      $or: [{ usageLimit: null }, { $expr: { $lt: ['$usedCount', '$usageLimit'] } }],
    },
    { $inc: { usedCount: 1 } },
    { returnDocument: 'after' }
  );
  if (!updated) return { redeemed: false, keys: [] };

  // Every use is counted per customer, limit or not, so a limit set later and the uses given back
  // on cancel always agree with what the customer really used
  const limit = updated.usageLimitPerUser;
  const counted = [];
  try {
    if (userId) {
      // With a limit this matches only while under it; otherwise the upsert's insert hits the
      // unique (coupon, user) index and the use is refused
      try {
        await CouponRedemption.findOneAndUpdate(
          { coupon: coupon._id, user: userId, ...(limit ? { count: { $lt: limit } } : {}) },
          { $inc: { count: 1 } },
          { upsert: true, returnDocument: 'after' }
        );
      } catch (error) {
        if (error?.code === 11000 && limit) throw new LimitReached();
        throw error;
      }
      counted.push(`user:${userId}`);
    }
    for (const entry of keys) {
      await countKeyUse(coupon._id, entry, limit);
      counted.push(entry.key);
    }
    return { redeemed: true, keys: counted };
  } catch (error) {
    await Coupon.updateOne({ _id: coupon._id, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } });
    await releaseCustomerCounts(coupon._id, counted);
    if (error instanceof LimitReached) return { redeemed: false, keys: [] };
    throw error;
  }
};

const isCustomer = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value) && ('keys' in value || 'userId' in value);

/** Takes one use off each counted key ('user:<id>' in CouponRedemption, the rest in CouponUse). */
const releaseCustomerCounts = async (couponId, keys) => {
  for (const key of keys) {
    if (key.startsWith('user:')) {
      await CouponRedemption.updateOne({ coupon: couponId, user: key.slice(5), count: { $gt: 0 } }, { $inc: { count: -1 } });
    } else {
      await CouponUse.updateOne({ coupon: couponId, key, count: { $gt: 0 } }, { $inc: { count: -1 } });
    }
  }
};

/**
 * Gives back one use of a coupon: after an order that redeemed it failed to save, or was cancelled.
 * @param {unknown} couponId
 * @param {string[]|unknown} counted the keys redeemCoupon counted (the order's couponKeys), or, for
 *   an order from before guest checkout, its user id
 */
const releaseCoupon = async (couponId, counted) => {
  await Coupon.updateOne({ _id: couponId, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } });
  if (Array.isArray(counted)) {
    await releaseCustomerCounts(couponId, counted);
  } else if (counted) {
    await CouponRedemption.updateOne({ coupon: couponId, user: counted, count: { $gt: 0 } }, { $inc: { count: -1 } });
  }
};

module.exports = { CouponError, computeDiscount, couponCustomer, evaluateCoupon, redeemCoupon, releaseCoupon };
