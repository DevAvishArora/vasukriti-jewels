const { validationResult } = require('express-validator');

/**
 * Ends the request with 400 when any express-validator chain before it failed.
 * Body: { success: false, message, errors: [{ field, message }] }
 * message is the first error's message, so clients that only show `message` still say something useful.
 */
const validate = (req, res, next) => {
  const result = validationResult(req);
  if (result.isEmpty()) return next();

  const errors = result
    .array({ onlyFirstError: true })
    .map((error) => ({ field: error.path, message: error.msg }));

  return res.status(400).json({
    success: false,
    message: errors[0]?.message || 'Invalid request',
    errors,
  });
};

module.exports = { validate };
