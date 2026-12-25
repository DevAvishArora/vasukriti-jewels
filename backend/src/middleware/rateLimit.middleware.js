const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/**
 * Every limiter answers 429 with the same JSON shape as the rest of the API.
 * The key is the client IP, which is only correct because app.js sets 'trust proxy'.
 */
const limiter = ({ windowMs, limit, message, keyGenerator, skipSuccessfulRequests = false }) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests,
    ...(keyGenerator ? { keyGenerator } : {}),
    handler: (req, res, next, options) => {
      res.status(options.statusCode).json({ success: false, message });
    },
  });

// General API rate limiter
const apiLimiter = limiter({
  windowMs: 15 * MINUTE,
  limit: process.env.NODE_ENV === 'production' ? 300 : 1000,
  message: 'Too many requests, please try again later.',
});

// Login, per IP before the body is read: stops one address spraying many accounts
const loginIpLimiter = limiter({
  windowMs: 15 * MINUTE,
  limit: 30,
  message: 'Too many login attempts, please try again later.',
});

// Login, per IP and email after the body is read: stops guessing one account's password
const loginLimiter = limiter({
  windowMs: 15 * MINUTE,
  limit: 10,
  message: 'Too many login attempts for this account, please try again in 15 minutes.',
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${loginEmail(req)}`,
});

/** The email a login names, lower-cased; '' when the body has none. */
const loginEmail = (req) => (typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '');

/**
 * Login, per account whatever the address: stops a password being guessed from many IPs at once.
 * Counts failed logins only, and allows more than the per-IP+account limit, so one person mistyping
 * from home is never stopped by it;
 * the cost of reaching it is a 15-minute wait for that account's password logins (Google sign-in
 * and password reset still work).
 */
const loginAccountLimiter = limiter({
  windowMs: 15 * MINUTE,
  limit: 20,
  message: 'Too many login attempts for this account, please try again in 15 minutes.',
  keyGenerator: (req) => `account:${loginEmail(req)}`,
  // Only failed logins count: the account's owner signing in successfully never uses it up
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

module.exports = {
  apiLimiter,
  loginIpLimiter,
  loginLimiter,
  loginAccountLimiter,
  refreshLimiter,
  passwordCheckLimiter,
  contactLimiter,
  reviewLimiter,
  registerLimiter,
  passwordResetLimiter,
  verificationEmailLimiter,
  orderLimiter,
};
