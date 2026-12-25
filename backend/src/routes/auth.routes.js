const express = require('express');
const { body } = require('express-validator');
const {
  register,
  login,
  getMe,
  refreshToken,
  requestLoginCode,
  googleLogin,
  logout,
  forgotPassword,
  resetPassword,
  verifyEmail,
  resendVerificationEmail,
} = require('../controllers/authController');
const { protect, optionalAuth } = require('../middleware/auth.middleware');
const { assertAcceptablePassword } = require('../utils/passwordPolicy');
const { throttleLogin } = require('../middleware/loginThrottle');
const {
  loginLimiter,
  refreshLimiter,
  verificationEmailLimiter,
} = require('../middleware/rateLimit.middleware');
const { validate } = require('../middleware/validate.middleware');
const { assertSafeName } = require('../utils/nameRules');

const router = express.Router();

// Validation middleware
const validateRegister = [
  body('fullName')
    .trim()
    .notEmpty()
    .withMessage('Full name is required')
    .isLength({ min: 2, max: 100 })
    .withMessage('Full name must be between 2 and 100 characters')
    .custom(assertSafeName),
  body('email')
    .trim()
    .notEmpty()
    .withMessage('Email is required')
    .isEmail()
    .withMessage('Please provide a valid email')
    .normalizeEmail(),
  body('password')
    .isString()
    .withMessage('Password is required')
    .bail()
    .custom(assertAcceptablePassword),
  body('phone')
    .optional({ values: 'falsy' })
    .trim()
    // The signup form allows spaces, dashes and brackets: drop them before checking
    .customSanitizer((value) => (typeof value === 'string' ? value.replace(/[\s()-]/g, '') : value))
    .isMobilePhone('en-IN')
    .withMessage('Please provide a valid phone number'),
];

const validateLogin = [
  body('email')
    .trim()
    .notEmpty()
    .withMessage('Email is required')
    .isEmail()
    .withMessage('Please provide a valid email')
    .normalizeEmail(),
  body('password').isString().notEmpty().withMessage('Password is required'),
  // The emailed one-time code, needed only while password sign-in for the email is paused
  body('code').optional().isString().isLength({ max: 12 }),
];

const validateForgotPassword = [
  body('email')
    .trim()
    .notEmpty()
    .withMessage('Email is required')
    .isEmail()
    .withMessage('Please provide a valid email')
    .normalizeEmail(),
];

const validateResetPassword = [
  body('token').isString().notEmpty().withMessage('Reset token is required'),
  body('newPassword')
    .isString()
    .withMessage('New password is required')
    .bail()
    .custom(assertAcceptablePassword),
];

const validateRefreshToken = [
  body('refreshToken').isString().notEmpty().withMessage('Refresh token is required'),
];

// Routes
// The per-IP limiters for these routes run in app.js, before the body is parsed
router.post('/register', validateRegister, validate, register);
// Per-address limits refuse; the per-account limit pauses password sign-in until a reset (loginThrottle.js)
router.post('/login', validateLogin, validate, loginLimiter, throttleLogin, login);
router.get('/me', protect, getMe);
router.post('/refresh-token', refreshLimiter, validateRefreshToken, validate, refreshToken);
router.post('/logout', optionalAuth, logout);
// Shares the forgot-password limit (app.js): it sends email
router.post('/login-code', validateForgotPassword, validate, requestLoginCode);
// The per-IP login limit for this route runs in app.js
router.post(
  '/google',
  [body('credential').isString().withMessage('Google credential is required').isLength({ min: 20, max: 4096 })],
  validate,
  googleLogin
);
router.post('/forgot-password', validateForgotPassword, validate, forgotPassword);
router.post('/reset-password', validateResetPassword, validate, resetPassword);
router.get('/verify-email/:token', verifyEmail);
router.post('/resend-verification', protect, verificationEmailLimiter, resendVerificationEmail);

module.exports = router;
