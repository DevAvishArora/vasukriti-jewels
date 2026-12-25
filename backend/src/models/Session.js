const mongoose = require('mongoose');

/**
 * One signed-in device: a refresh-token family.
 *
 * The refresh token is a JWT carrying this session's id (sid) and a random id (jti). Only the
 * current jti is accepted; each refresh replaces it (rotation). The one before is kept for a short
 * grace period, so two tabs refreshing at the same moment both succeed. An older jti coming back
 * means someone kept a copy of a used token: the whole session is revoked (reuse detection).
 *
 * Access tokens carry the sid too, and `protect` refuses them once the session is revoked, so
 * logging out, changing or resetting the password ends a session at once.
 */
const sessionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    currentJti: { type: String, required: true },
    previousJti: { type: String, default: null },
    rotatedAt: { type: Date, default: null },
    // Absolute end of the session, however often it is refreshed
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, default: null },
    lastUsedAt: { type: Date, default: Date.now },
    method: { type: String, enum: ['password', 'register', 'google'], required: true },
  },
  { timestamps: true }
);

// MongoDB deletes a session once it has expired
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('Session', sessionSchema);
