const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { lookupPincode, reverseGeocode, LookupError } = require('../utils/locationLookup');
const logger = require('../utils/logger');

const router = express.Router();

const MINUTE = 60 * 1000;

/**
 * Per client, so one visitor cannot use the shop to hammer the public services behind it. Both
 * are public (a guest can check a PIN), answer only address help and keep nothing.
 */
const limited = (limit) =>
  rateLimit({
    windowMs: MINUTE,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res, next, options) => {
      res.status(options.statusCode).json({ success: false, message: 'Too many address lookups. Please wait a minute, or type your address.' });
    },
  });

const answer = (res, task) =>
  task.then(
    (data) => {
      // Shared by every visitor and changes rarely; private, because a point is personal data
      res.set('Cache-Control', 'private, max-age=3600');
      res.json({ success: true, data });
    },
    (error) => {
      if (error instanceof LookupError) {
        res.status(error.status).json({ success: false, message: error.message });
        return;
      }
      logger.error({ message: `Address lookup failed: ${error.message}` });
      res.status(502).json({ success: false, message: 'Address lookup is not available right now. Please type your address.' });
    }
  );

// GET /api/location/pincode/302001 -> { pincode, city, district, state, localities }
router.get('/pincode/:pin', limited(30), (req, res) => answer(res, lookupPincode(String(req.params.pin))));

// GET /api/location/reverse?lat=26.91&lon=75.79 -> { addressLine1, addressLine2, city, state, pincode, country, inIndia }
router.get('/reverse', limited(10), (req, res) => {
  const lat = Number.parseFloat(String(req.query.lat ?? ''));
  const lon = Number.parseFloat(String(req.query.lon ?? ''));
  return answer(res, reverseGeocode(lat, lon));
});

module.exports = router;
