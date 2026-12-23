const mongoose = require('mongoose');

/**
 * Answers 503 at once when the database is not connected, instead of letting
 * Mongoose queue the query for 10 seconds and then fail with a 500.
 * The frontend can then show a "temporarily unavailable" state straight away.
 */
const requireDatabase = (req, res, next) => {
  if (mongoose.connection.readyState === 1) return next();
  res.set('Retry-After', '30');
  return res.status(503).json({
    success: false,
    message: 'Service temporarily unavailable. Please try again shortly.',
  });
};

module.exports = requireDatabase;
