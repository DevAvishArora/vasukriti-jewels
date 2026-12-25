const crypto = require('crypto');

// Access and refresh tokens are issued by utils/sessions.js.

/** A random token for email verification and password reset links (256 bits, hex). */
const generateRandomToken = () => crypto.randomBytes(32).toString('hex');

/** The SHA-256 of a link token: only the hash is stored, so a database leak gives no usable links. */
const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

module.exports = {
  generateRandomToken,
  hashToken,
};
