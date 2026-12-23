const express = require('express');
const router = express.Router();
const {
  getSettings,
  updateSettings,
  getPublicSettings,
  updateSettingsSection,
  resetSettings,
} = require('../controllers/settingsController');
const { protect, adminOnly } = require('../middleware/auth.middleware');

// Public route
router.get('/public', getPublicSettings);

// Admin routes: settings hold payment and mail credentials, so staff cannot read or change them
router.use(protect);
router.use(adminOnly);

router.route('/').get(getSettings).put(updateSettings);
router.post('/reset', resetSettings);
router.patch('/:section', updateSettingsSection);

module.exports = router;
