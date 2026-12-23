const express = require('express');
const { body } = require('express-validator');
const {
  register,
  login,
  getMe,
  refreshToken,
  forgotPassword,
  resetPassword,
  verifyEmail,
  resendVerificationEmail,
} = require('../controllers/authController');
const { protect } = require('../middleware/auth.middleware');
const { loginLimiter, verificationEmailLimiter } = require('../middleware/rateLimit.middleware');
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
    .notEmpty()
    .withMessage('Password is required')
    .isLength({ min: 6, max: 128 })
    .withMessage('Password must be between 6 and 128 characters'),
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
    .notEmpty()
    .withMessage('New password is required')
    .isLength({ min: 6, max: 128 })
    .withMessage('Password must be between 6 and 128 characters'),
];

const validateRefreshToken = [
  body('refreshToken').isString().notEmpty().withMessage('Refresh token is required'),
];

// Routes
// The per-IP limiters for these routes run in app.js, before the body is parsed
router.post('/register', validateRegister, validate, register);
router.post('/login', validateLogin, validate, loginLimiter, login);
router.get('/me', protect, getMe);
router.post('/refresh-token', validateRefreshToken, validate, refreshToken);
router.post('/forgot-password', validateForgotPassword, validate, forgotPassword);
router.post('/reset-password', validateResetPassword, validate, resetPassword);
router.get('/verify-email/:token', verifyEmail);
router.post('/resend-verification', protect, verificationEmailLimiter, resendVerificationEmail);

module.exports = router;
