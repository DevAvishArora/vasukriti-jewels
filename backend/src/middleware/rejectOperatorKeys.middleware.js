const { findOperatorKey } = require('../utils/bodyFields');

/**
 * Refuses, with 400, any parsed body holding a key that starts with '$' or contains '.', at any
 * depth (see utils/bodyFields.js). No client form sends such keys; they only serve to smuggle
 * MongoDB operators or sub-document paths into a write. Raw bodies (the Razorpay webhook keeps
 * its bytes as a Buffer) are not objects and pass untouched.
 */
const rejectOperatorKeys = (req, res, next) => {
  const key = findOperatorKey(req.body);
  if (!key) return next();
  return res.status(400).json({
    success: false,
    message: `Field names may not start with '$' or contain '.': ${key}`,
    errors: [{ field: key, message: "Field names may not start with '$' or contain '.'" }],
  });
};

module.exports = { rejectOperatorKeys };
