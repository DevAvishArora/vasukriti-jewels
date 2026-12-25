/**
 * Linking guest orders to an account.
 *
 * A guest order shows in an account's order history only once that account has PROVED it owns the
 * order's email: the account is verified and its email is exactly the order's guest email. Both
 * are stored in the same form (express-validator's normalizeEmail, as signup and login use, so a
 * Gmail address with or without dots is one mailbox in both), and they are compared for equality
 * only: no further folding.
 *
 * It runs when an account proves its email or signs in with it already proved: email verification,
 * a password reset that verifies the address, password login and Google sign-in of a verified
 * account. Never on registration: anyone can register any address, and registering is not proof.
 * A guest checking out with an email that has an account is never told so, and the order stays a
 * guest order until that account signs in (or verifies) as above.
 *
 * Linking only adds `user` (and guestLinkedAt) to orders that have none; the guest details and the
 * private links stay, so the link in the customer's email keeps working.
 */
const Order = require('../models/Order');
const logger = require('./logger');

/**
 * Links every unlinked guest order whose email is this verified account's email.
 * @param {{ _id: unknown, email: string, isVerified: boolean, isActive?: boolean }} user
 * @returns {Promise<number>} how many orders were linked (0 when the account is not verified)
 */
const linkGuestOrdersToUser = async (user) => {
  if (!user?.isVerified || user.isActive === false || typeof user.email !== 'string' || !user.email) return 0;
  const result = await Order.updateMany(
    { 'guest.email': user.email, user: null },
    { $set: { user: user._id, guestLinkedAt: new Date() } }
  );
  if (result.modifiedCount > 0) logger.info(`Linked ${result.modifiedCount} guest order(s) to user ${user._id}`);
  return result.modifiedCount;
};

/**
 * linkGuestOrdersToUser for a sign-in or verification: a failure is logged and never fails the
 * request that proved the email (the orders link on the next sign-in instead).
 */
const linkGuestOrdersQuietly = async (user) => {
  try {
    return await linkGuestOrdersToUser(user);
  } catch (error) {
    logger.error(`Guest orders could not be linked to user ${user?._id}: ${error.message}`);
    return 0;
  }
};

module.exports = { linkGuestOrdersToUser, linkGuestOrdersQuietly };
