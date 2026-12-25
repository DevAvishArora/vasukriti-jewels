const express = require('express');
const router = express.Router();
const {
  submitContactForm,
  getAllContacts,
  getContactById,
  updateContactStatus,
  deleteContact,
  getContactStats,
} = require('../controllers/contactController');
const { body } = require('express-validator');
const { protect, admin } = require('../middleware/auth.middleware');
const { contactLimiter } = require('../middleware/rateLimit.middleware');
const { validate } = require('../middleware/validate.middleware');
const { phoneField } = require('../validators/contactFields');

// The same rules as the contact form on the site (frontend contact page): the email is checked
// with validator's isEmail, as at registration; the phone is optional and stored as E.164
const validateContact = [
  body('name').isString().withMessage('Name is required').bail().trim().isLength({ min: 2, max: 100 }).withMessage('Name must be at least 2 characters'),
  body('email').isString().withMessage('Email is required').bail().trim().isEmail().withMessage('Please provide a valid email'),
  phoneField('phone', { optional: true }),
  body('subject').isString().withMessage('Subject is required').bail().trim().isLength({ min: 3, max: 200 }).withMessage('Subject must be at least 3 characters'),
  body('message').isString().withMessage('Message is required').bail().trim().isLength({ min: 10, max: 5000 }).withMessage('Message must be at least 10 characters'),
];

// Public route
router.post('/', contactLimiter, validateContact, validate, submitContactForm);

// Admin routes
router.get('/', protect, admin, getAllContacts);
router.get('/stats', protect, admin, getContactStats);
router.get('/:id', protect, admin, getContactById);
router.patch('/:id/status', protect, admin, updateContactStatus);
router.delete('/:id', protect, admin, deleteContact);

module.exports = router;
