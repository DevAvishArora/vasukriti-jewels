const express = require('express');
const router = express.Router();
const { body, param, query } = require('express-validator');
const {
  getCustomers,
  getCustomer,
  getCustomerOrders,
  updateCustomerStatus,
  getCustomerStats,
  deleteCustomer,
} = require('../controllers/customerController');
const { protect, admin, adminOnly } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');

const validateCustomerId = [param('id').isMongoId().withMessage('Invalid customer ID')];

// All routes are protected and require admin access
router.use(protect);
router.use(admin);

// @route   GET /api/customers/analytics/stats
// @desc    Get customer analytics and statistics
// @access  Private/Admin
router.get('/analytics/stats', getCustomerStats);

// @route   GET /api/customers
// @desc    Get all customers with filtering
// @access  Private/Admin
router.get('/', getCustomers);

// @route   GET /api/customers/:id
// @desc    Get single customer with detailed info
// @access  Private/Admin
router.get('/:id', validateCustomerId, validate, getCustomer);

// @route   GET /api/customers/:id/orders
// @desc    Get customer's order history
// @access  Private/Admin
router.get('/:id/orders', validateCustomerId, validate, getCustomerOrders);

// @route   PUT /api/customers/:id/status
// @desc    Update customer status (active/inactive)
// @access  Private/Admin
// Admin-only: staff may look at customers but not enable or disable their accounts
router.put(
  '/:id/status',
  adminOnly,
  [
    ...validateCustomerId,
    body('isActive').isBoolean({ strict: true }).withMessage('isActive must be true or false'),
  ],
  validate,
  updateCustomerStatus
);

// @route   DELETE /api/customers/:id
// @desc    Delete (deactivate) customer
// @access  Private/Admin (not staff)
router.delete('/:id', adminOnly, validateCustomerId, validate, deleteCustomer);

module.exports = router;
