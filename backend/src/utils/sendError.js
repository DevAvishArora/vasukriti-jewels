const logger = require('./logger');
const { classify } = require('../middleware/error.middleware');

/**
 * Answers a request whose controller caught an error, the way the error middleware would:
 * a Mongoose validation or cast error, a duplicate key or an error carrying a 4xx status is the
 * client's mistake and gets that 4xx with its message; anything else is a 500 with the
 * controller's own generic message, never the error's text (it can carry driver internals).
 *
 * @param {import('express').Response} res
 * @param {Error} error the caught error
 * @param {string} failureMessage what a 500 says, e.g. 'Failed to update FAQ'
 */
const sendError = (res, error, failureMessage) => {
  const { status, message, errors } = classify(error, res);
  if (status >= 500) {
    logger.error({ message: `${failureMessage}: ${error.message}`, stack: error.stack });
    return res.status(500).json({ success: false, message: failureMessage });
  }
  logger.warn({ message: `${failureMessage}: ${message}`, status });
  const body = { success: false, message };
  if (errors) body.errors = errors;
  return res.status(status).json(body);
};

module.exports = { sendError };
