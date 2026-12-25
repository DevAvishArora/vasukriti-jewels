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
      // Only the kind of failure: an upstream message could carry the coordinates or the address
      logger.error({ message: 'Address lookup failed unexpectedly', kind: error?.name ?? 'unknown' });
      res.status(502).json({ success: false, message: 'Address lookup is not available right now. Please type your address.' });
    }
  );

// GET /api/location/pincode/302001 -> { pincode, city, district, state, localities }
router.get('/pincode/:pin', limited(30), (req, res) => answer(res, lookupPincode(String(req.params.pin))));

/** A coordinate from the JSON body: a number, or a numeric string; anything else is NaN. */
const coordinate = (value) => {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && /^-?\d{1,3}(\.\d+)?$/.test(value.trim())) return Number(value);
  return Number.NaN;
};

// POST /api/location/reverse { lat, lon } -> { addressLine1, addressLine2, city, state, pincode, country, inIndia }
// A POST with the point in the body, never in the URL: request and error logs record URLs, and
// a shopper's location is personal data. Nothing here logs the body, the point or the address.
router.post('/reverse', limited(10), (req, res) => answer(res, reverseGeocode(coordinate(req.body?.lat), coordinate(req.body?.lon))));

module.exports = router;
