const logger = require('../utils/logger');
const { redactUrl } = require('../utils/redact');

// Not Found Middleware
const notFound = (req, res, next) => {
  const error = new Error(`Not Found - ${redactUrl(req.originalUrl)}`);
  error.status = 404;
  next(error);
};

const JWT_ERRORS = new Set(['JsonWebTokenError', 'TokenExpiredError', 'NotBeforeError']);

/**
 * Works out the HTTP status and client-safe message for an error.
 * Order: known error types first, then an explicit err.status / err.statusCode,
 * then a status a controller set with res.status() before throwing, else 500.
 */
const classify = (err, res) => {
  if (err.type === 'entity.parse.failed') {
    return { status: 400, message: 'Malformed JSON in request body' };
  }
  if (err.type === 'entity.too.large') {
    return { status: 413, message: 'Request body is too large' };
  }
  if (err.name === 'CastError') {
    return { status: 400, message: `Invalid ${err.path || 'value'}` };
  }
  if (err.name === 'ValidationError' && err.errors) {
    const errors = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    return { status: 400, message: errors[0]?.message || 'Validation failed', errors };
  }
  if (err.code === 11000) {
    const fields = Object.keys(err.keyPattern || err.keyValue || {});
    return {
      status: 409,
      message: fields.length ? `A record with this ${fields.join(', ')} already exists` : 'Duplicate record',
    };
  }
  if (JWT_ERRORS.has(err.name)) {
    return { status: 401, message: err.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token' };
  }
  if (err.name === 'MulterError') {
    return { status: err.code === 'LIMIT_FILE_SIZE' ? 413 : 400, message: err.message };
  }

  const explicit = err.status || err.statusCode;
  if (Number.isInteger(explicit) && explicit >= 400 && explicit <= 599) {
    return { status: explicit, message: err.message, expected: true };
  }
  if (res.statusCode >= 400 && res.statusCode <= 599) {
    return { status: res.statusCode, message: err.message, expected: true };
  }
  return { status: 500, message: err.message };
};

// Error Handler Middleware
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  const isDevelopment = process.env.NODE_ENV === 'development';
  const { status, message, errors, expected } = classify(err, res);

  // A body that failed to parse is never logged: Node's JSON error quotes a piece of it, which
  // can be a password or a shopper's location
  const bodyError = err.type === 'entity.parse.failed' || err.type === 'entity.too.large';
  const logEntry = { message: bodyError ? message : err.message, status, url: redactUrl(req.originalUrl), method: req.method };
  if (status >= 500) {
    logger.error({ ...logEntry, stack: err.stack });
  } else {
    logger.warn(logEntry);
  }

  // An unexpected 5xx may carry internals (driver messages, paths): only development sees them
  const safeMessage = status >= 500 && !expected && !isDevelopment
    ? 'Something went wrong. Please try again later.'
    : message;

  const body = { success: false, message: safeMessage };
  if (errors) body.errors = errors;
  // Exactly 'development': staging and production never get a stack
  if (isDevelopment) body.stack = err.stack;

  res.status(status).json(body);
};

module.exports = { notFound, errorHandler, classify };
