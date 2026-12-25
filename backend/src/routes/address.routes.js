const express = require('express');
const { body } = require('express-validator');
const {
  getAddresses,
  addAddress,
  updateAddress,
  deleteAddress,
  setDefaultAddress,
} = require('../controllers/addressController');
const { protect } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');
const { phoneField, pincodeField } = require('../validators/contactFields');

const router = express.Router();

// Validation middleware
const validateAddress = [
  body('fullName')
    .trim()
    .notEmpty()
    .withMessage('Full name is required')
    .isLength({ min: 2 })
    .withMessage('Full name must be at least 2 characters'),
  // A mobile number, stored as E.164 (+919876543210); 10-digit Indian numbers are accepted
  phoneField('phone'),
  body('addressLine1')
    .trim()
    .notEmpty()
    .withMessage('Address line 1 is required'),
  body('city')
    .trim()
    .notEmpty()
    .withMessage('City is required'),
  body('state')
    .trim()
    .notEmpty()
    .withMessage('State is required'),
  pincodeField('pincode'),
  body('label')
    .optional()
    .isIn(['home', 'work', 'other'])
    .withMessage('Label must be home, work, or other'),
];

// All routes require authentication
router.use(protect);

// Routes
router.route('/')
  .get(getAddresses)
  .post(validateAddress, validate, addAddress);

router.route('/:id')
  .put(validateAddress, validate, updateAddress)
  .delete(deleteAddress);

router.patch('/:id/set-default', setDefaultAddress);

module.exports = router;
