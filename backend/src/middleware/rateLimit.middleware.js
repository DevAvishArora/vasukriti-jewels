const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/**
 * Every limiter answers 429 with the same JSON shape as the rest of the API.
 * The key is the client IP, which is only correct because app.js sets 'trust proxy'.
 */
const limiter = ({ windowMs, limit, message, keyGenerator }) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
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
  keyGenerator: (req) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return `${ipKeyGenerator(req.ip)}|${email}`;
  },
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

// Create order rate limiter
const orderLimiter = limiter({
  windowMs: HOUR,
  limit: 10,
  message: 'Too many orders created, please try again later.',
});

module.exports = {
  apiLimiter,
  loginIpLimiter,
  loginLimiter,
  registerLimiter,
  passwordResetLimiter,
  verificationEmailLimiter,
  orderLimiter,
};
