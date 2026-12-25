const express = require('express');
const { body } = require('express-validator');
const validator = require('validator');
const router = express.Router();
const {
  getSettings,
  updateSettings,
  getPublicSettings,
  updateSettingsSection,
  resetSettings,
} = require('../controllers/settingsController');
const { protect, adminOnly } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');

// Digits, spaces, brackets, dashes and one leading +, with 7 to 15 digits (landlines included)
const isContactPhone = (value) =>
  /^\+?[\d\s()-]+$/.test(value) && /^\d{7,15}$/.test(value.replace(/\D/g, ''));

/**
 * The contact details the storefront shows. Each may be left empty (the storefront then shows
 * nothing for it); when given it must be usable. Social links must be http(s) web addresses,
 * because the storefront turns them into links.
 */
const validateContactSettings = [
  body('siteName')
    .optional()
    .isString()
    .trim()
    .notEmpty()
    .withMessage('Site name cannot be empty')
    .isLength({ max: 100 })
    .withMessage('Site name must be at most 100 characters'),
  body('contactEmail')
    .optional({ values: 'null' })
    .isString()
    .trim()
    .custom((value) => value === '' || validator.isEmail(value))
    .withMessage('Please provide a valid contact email'),
  body('contactPhone')
    .optional({ values: 'null' })
    .isString()
    .trim()
    .custom((value) => value === '' || isContactPhone(value))
    .withMessage('Please provide a valid contact phone number'),
  body(['address.street', 'address.city', 'address.state', 'address.zipCode', 'address.country'])
    .optional({ values: 'null' })
    .isString()
    .withMessage('Address fields must be text')
    .trim()
    .isLength({ max: 200 })
    .withMessage('Address fields must be at most 200 characters'),
  body(['socialMedia.facebook', 'socialMedia.instagram', 'socialMedia.twitter', 'socialMedia.youtube', 'socialMedia.pinterest'])
    .optional({ values: 'null' })
    .isString()
    .trim()
    .custom(
      (value) =>
        value === '' ||
        validator.isURL(value, { protocols: ['http', 'https'], require_protocol: true })
    )
    .withMessage('Social links must be full web addresses starting with https://'),
];

// Public route
router.get('/public', getPublicSettings);

// Admin routes: settings run the shop (payment options, prices, contact details), so staff cannot
// read or change them. Payment and mail keys are not settings: they live in the environment only
router.use(protect);
router.use(adminOnly);

router.route('/').get(getSettings).put(validateContactSettings, validate, updateSettings);
router.post('/reset', resetSettings);
/**
 * PATCH /:section sends one section's value as the body. It is checked with the same rules as
 * PUT by viewing it as { [section]: body }, so a section update cannot store what PUT refuses
 * (a javascript: social link, a non-text address field).
 */
const asSectionOfSettings = (req, res, next) => {
  req.body = { [req.params.section]: req.body };
  next();
};
router.patch('/:section', asSectionOfSettings, validateContactSettings, validate, updateSettingsSection);

module.exports = router;
