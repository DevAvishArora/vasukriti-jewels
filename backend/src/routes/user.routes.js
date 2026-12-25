const express = require('express');
const router = express.Router();
const {
  getAllUsers,
  getUserById,
  createUser,
  updateUser,
  toggleUserStatus,
  deleteUser,
  getUserStats,
  updateProfile,
  getProfile,
  changePassword,
  isEmailChange,
} = require('../controllers/userController');
const { verificationEmailLimiter, passwordCheckLimiter } = require('../middleware/rateLimit.middleware');
const { assertAcceptablePassword } = require('../utils/passwordPolicy');
const { body, param } = require('express-validator');
const { protect, adminOnly } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');
const { phoneField } = require('../validators/contactFields');
const { USER_ROLES } = require('../models/User');
const { assertSafeName } = require('../utils/nameRules');

const validateProfile = [
  body('fullName')
    .optional()
    .isString()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Full name must be between 2 and 100 characters')
    .custom(assertSafeName),
  // Normalised the same way as at registration, so one mailbox cannot back two accounts
  body('email')
    .optional()
    .isString()
    .trim()
    .isEmail()
    .withMessage('Please provide a valid email')
    .normalizeEmail(),
  // Optional: a mobile number stored as E.164, or empty to clear it (validators/contactFields.js)
  phoneField('phone', { optional: true }),
  body('currentPassword').optional().isString(),
];

// An email change sends a verification email: it draws on the same per-user budget as resend,
// and it checks the current password, so it also counts against the password-check budget
const limitEmailChange = (req, res, next) =>
  isEmailChange(req)
    ? passwordCheckLimiter(req, res, (error) => (error ? next(error) : verificationEmailLimiter(req, res, next)))
    : next();

const validateUserId = [param('id').isMongoId().withMessage('Invalid user ID')];

const validateCreateUser = [
  body('fullName')
    .isString()
    .trim()
    .notEmpty()
    .withMessage('Full name is required')
    .isLength({ max: 100 })
    .custom(assertSafeName),
  body('email').isString().trim().isEmail().withMessage('Please provide a valid email').normalizeEmail(),
  body('password').isString().withMessage('Password is required').bail().custom(assertAcceptablePassword),
  body('role').isIn(['admin', 'staff']).withMessage('Role must be admin or staff'),
];

const validateUpdateUser = [
  ...validateUserId,
  body('email').optional().isString().trim().isEmail().withMessage('Please provide a valid email').normalizeEmail(),
  body('role').optional().isIn(USER_ROLES).withMessage(`Role must be one of: ${USER_ROLES.join(', ')}`),
];

// All routes require authentication and admin role
router.use(protect);

// Profile routes (for authenticated users, must be before admin middleware)
router.route('/profile')
  .get(getProfile)
  .put(validateProfile, validate, limitEmailChange, updateProfile);

// Change password route: the new password follows the registration rules
const validateChangePassword = [
  body('currentPassword').isString().notEmpty().withMessage('Current password is required'),
  body('newPassword')
    .isString()
    .withMessage('New password is required')
    .bail()
    .custom(assertAcceptablePassword),
];
router.put('/change-password', passwordCheckLimiter, validateChangePassword, validate, changePassword);

// User management is admin-only: staff run the shop but do not manage accounts
router.use(adminOnly);

// Stats route (must be before :id routes)
router.get('/stats', getUserStats);

// Main CRUD routes
router.route('/').get(getAllUsers).post(validateCreateUser, validate, createUser);

router
  .route('/:id')
  .get(validateUserId, validate, getUserById)
  .put(validateUpdateUser, validate, updateUser)
  .delete(validateUserId, validate, deleteUser);

// Toggle active status
router.patch('/:id/toggle-status', validateUserId, validate, toggleUserStatus);

module.exports = router;
