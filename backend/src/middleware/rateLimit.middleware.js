const { rateLimit, ipKeyGenerator, MemoryStore } = require('express-rate-limit');

/** Every limiter's in-memory store, so resetRateLimits() can empty them all. */
const stores = [];

/** Forgets every count. Tests call it between cases; the app never does. */
const resetRateLimits = () => {
  for (const store of stores) store.resetAll();
};

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/**
 * Every limiter answers 429 with the same JSON shape as the rest of the API.
 * The key is the client IP, which is only correct because app.js sets 'trust proxy'.
 */
const limiter = ({ windowMs, limit, message, keyGenerator, skipSuccessfulRequests = false, onLimit }) => {
  const store = new MemoryStore();
  stores.push(store);
  return rateLimit({
    store,
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests,
    ...(keyGenerator ? { keyGenerator } : {}),
    handler: (req, res, next, options) => {
      if (onLimit) return onLimit(req, res);
      return res.status(options.statusCode).json({ success: false, message });
    },
  });
};

/** The email a login names, lower-cased; '' when the body has none. */
const loginEmail = (req) => (typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '');

// General API rate limiter
const apiLimiter = limiter({
  windowMs: 15 * MINUTE,
  limit: process.env.NODE_ENV === 'production' ? 300 : 1000,
  message: 'Too many requests, please try again later.',
});

// Failed logins, per IP before the body is read: stops one address spraying many accounts
const loginIpLimiter = limiter({
  windowMs: 15 * MINUTE,
  limit: 50,
  message: 'Too many login attempts, please try again later.',
  skipSuccessfulRequests: true,
});

// Failed logins, per IP and email after the body is read: stops guessing one account's password
const loginLimiter = limiter({
  windowMs: 15 * MINUTE,
  limit: 10,
  message: 'Too many login attempts for this account, please try again in 15 minutes.',
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${loginEmail(req)}`,
  skipSuccessfulRequests: true,
});

// Token refreshes, per IP: a browser refreshes about every 15 minutes, so this is generous
const refreshLimiter = limiter({
  windowMs: 15 * MINUTE,
  limit: 60,
  message: 'Too many requests, please try again later.',
});

/** Checks of a signed-in user's current password (change password), per user. */
const passwordCheckLimiter = limiter({
  windowMs: 15 * MINUTE,
  limit: 10,
  message: 'Too many attempts, please try again in 15 minutes.',
  keyGenerator: (req) => `user:${req.user?._id}`,
});

// Contact form, per IP: stops the public form being used to flood the inbox
const contactLimiter = limiter({
  windowMs: HOUR,
  limit: 5,
  message: 'Too many messages sent, please try again later.',
});

// New reviews, per user
const reviewLimiter = limiter({
  windowMs: HOUR,
  limit: 10,
  message: 'Too many reviews submitted, please try again later.',
  keyGenerator: (req) => `user:${req.user?._id}`,
});

const registerLimiter = limiter({
  windowMs: HOUR,
  limit: 5,
  message: 'Too many accounts created from this network, please try again later.',
});

// Forgot-password and reset-password share one bucket
const passwordResetLimiter = limiter({
  windowMs: HOUR,
  limit: 5,
  message: 'Too many password reset requests, please try again later.',
});

/** The forgot-password limit's key: the client address and the email together. */
const forgotPasswordKey = (ip, email) => `forgot:${ipKeyGenerator(ip || '')}|${String(email || '').trim().toLowerCase()}`;

/**
 * Forgot-password, per address and email: at most 3 an hour. Keyed on both, so a stranger cannot
 * use up the owner's allowance; mail volume per account is bounded by there being one valid link
 * at a time (authController.forgotPassword). Past it the request gets the usual answer (the same
 * for every email, so the limit reveals nothing) and no email is sent. A successful reset clears
 * the count for the address it came from.
 */
const forgotPasswordEmailLimiter = limiter({
  windowMs: HOUR,
  limit: 3,
  // Spelled out (not forgotPasswordKey(req.ip, …)) so express-rate-limit sees ipKeyGenerator applied
  // to the address: an IPv6 visitor counts per /56 network, not per address it can rotate
  keyGenerator: (req) => `forgot:${ipKeyGenerator(req.ip || '')}|${String(loginEmail(req) || '').trim().toLowerCase()}`,
  onLimit: (req, res) =>
    res.status(200).json({
      success: true,
      message: 'If an account exists with that email, a password reset link has been sent.',
    }),
});

/**
 * Verification emails, per user (after protect): one budget shared by resend-verification
 * and profile updates that change the email, so neither can be used to send mail in bulk.
 */
const verificationEmailLimiter = limiter({
  windowMs: HOUR,
  limit: 5,
  message: 'Too many verification emails requested, please try again in an hour.',
  keyGenerator: (req) => `user:${req.user?._id}`,
});

// Orders placed, per user (after protect): stops fake orders tying up stock
const orderLimiter = limiter({
  windowMs: HOUR,
  limit: 10,
  message: 'Too many orders created, please try again later.',
  keyGenerator: (req) => `user:${req.user?._id}`,
});

// Guest checkout: orders placed without an account, per client address. The per-email and
// per-phone limits are counted in the database (controllers/guestOrderController.js).
const guestOrderLimiter = limiter({
  windowMs: HOUR,
  limit: 10,
  message: 'Too many orders from this network, please try again later.',
});

// Guest order private links (view, payment), per client address. A token is 256 bits, so this is
// not what stops guessing; it keeps one address from hammering the lookups.
const guestLinkLimiter = limiter({
  windowMs: 15 * MINUTE,
  limit: 60,
  message: 'Too many requests, please try again later.',
});

// "Find my order", per client address
const findOrderLimiter = limiter({
  windowMs: HOUR,
  limit: 10,
  message: 'Too many requests, please try again in an hour.',
});

/**
 * "Find my order", per email from every address: at most 5 link emails an hour reach one inbox.
 * Past it the request gets the usual answer (the same whether or not an order matched), and no
 * email is sent.
 */
const findOrderEmailLimiter = limiter({
  windowMs: HOUR,
  limit: 5,
  keyGenerator: (req) => `find-order:${typeof req.body?.email === 'string' ? req.body.email : ''}`,
  onLimit: (req, res) => res.status(200).json(FIND_ORDER_RESPONSE),
});

// "Do you deliver to my PIN code?" per client address. Answers are cached on the server, so this
// mostly keeps one address from walking through every PIN code (utils/deliveryCheck.js).
const deliveryCheckLimiter = limiter({
  windowMs: MINUTE,
  limit: 30,
  message: 'Too many delivery checks. Please wait a minute and try again.',
});

// Shiprocket tracking webhooks, per sending address, before the token is checked: a burst of
// tracking updates is normal, a flood of wrong tokens is not
const shippingWebhookLimiter = limiter({
  windowMs: MINUTE,
  limit: 120,
  message: 'Too many requests, please try again later.',
});

/** The one answer "Find my order" gives, whatever happened. */
const FIND_ORDER_RESPONSE = Object.freeze({
  success: true,
  message: 'If an order with that number was placed with that email, we have emailed its link there.',
});

module.exports = {
  FIND_ORDER_RESPONSE,
  deliveryCheckLimiter,
  shippingWebhookLimiter,
  guestOrderLimiter,
  guestLinkLimiter,
  findOrderLimiter,
  findOrderEmailLimiter,
  resetRateLimits,
  apiLimiter,
  loginIpLimiter,
  loginLimiter,
  refreshLimiter,
  passwordCheckLimiter,
  contactLimiter,
  reviewLimiter,
  registerLimiter,
  passwordResetLimiter,
  verificationEmailLimiter,
  forgotPasswordEmailLimiter,
  forgotPasswordKey,
  orderLimiter,
};
