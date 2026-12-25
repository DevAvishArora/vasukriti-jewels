/**
 * Sign-in sessions: access tokens, rotating refresh tokens, and revocation.
 *
 * Access token:  JWT { id, sid, typ: 'access' } signed with JWT_SECRET, JWT_EXPIRE (default 15m).
 * Refresh token: JWT { id, sid, jti, typ: 'refresh' } signed with JWT_REFRESH_SECRET, valid for
 *                JWT_REFRESH_EXPIRE (default 7d) but never past the session's absolute end
 *                (SESSION_MAX_DAYS, default 30).
 *
 * See models/Session.js for rotation and reuse detection.
 */
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const Session = require('../models/Session');
const logger = require('./logger');

const ALGORITHM = 'HS256';
/** How long the refresh token just replaced still works: two tabs refreshing at once both succeed. */
const ROTATION_GRACE_MS = 30 * 1000;
/** Older sessions beyond this many per user are revoked when a new one starts. */
const MAX_SESSIONS_PER_USER = 10;
const DEFAULT_REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;
const DEFAULT_SESSION_MAX_DAYS = 30;

/** A sign-in the server refuses; `status` is the HTTP status to answer with. */
class SessionError extends Error {
  constructor(message, status = 401) {
    super(message);
    this.name = 'SessionError';
    this.status = status;
  }
}

const SESSION_ENDED = 'Your session has ended. Please log in again.';

const UNITS = { s: 1, m: 60, h: 60 * 60, d: 24 * 60 * 60 };

/**
 * Seconds in a duration written as jsonwebtoken accepts it: '15m', '12h', '7d', '45s' or a plain
 * number of seconds. Anything else gives `fallback`.
 */
const durationSeconds = (value, fallback) => {
  if (value === undefined || value === null || value === '') return fallback;
  const match = /^\s*(\d+)\s*([smhd]?)\s*$/i.exec(String(value));
  if (!match) return fallback;
  const seconds = Number(match[1]) * UNITS[(match[2] || 's').toLowerCase()];
  return seconds > 0 ? seconds : fallback;
};

const refreshTtlSeconds = () => durationSeconds(process.env.JWT_REFRESH_EXPIRE, DEFAULT_REFRESH_TTL_SECONDS);
const sessionMaxMs = () =>
  durationSeconds(process.env.SESSION_MAX_DAYS && `${process.env.SESSION_MAX_DAYS}d`, DEFAULT_SESSION_MAX_DAYS * 86400) * 1000;

const newJti = () => crypto.randomBytes(16).toString('hex');

const signAccessToken = (userId, sessionId) =>
  jwt.sign({ id: String(userId), sid: String(sessionId), typ: 'access' }, process.env.JWT_SECRET, {
    algorithm: ALGORITHM,
    expiresIn: process.env.JWT_EXPIRE || '15m',
  });

const signRefreshToken = (session, jti) => {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const sessionEnd = Math.floor(session.expiresAt.getTime() / 1000);
  const exp = Math.min(nowSeconds + refreshTtlSeconds(), sessionEnd);
  return jwt.sign(
    { id: String(session.user), sid: String(session._id), jti, typ: 'refresh', exp },
    process.env.JWT_REFRESH_SECRET,
    { algorithm: ALGORITHM }
  );
};

/**
 * Starts a session for a user who has just proved who they are.
 * @param {{ _id: unknown }} user
 * @param {{ method: 'password'|'register'|'google' }} options
 * @returns {Promise<{ token: string, refreshToken: string, sessionId: string }>}
 */
const createSession = async (user, { method }) => {
  const jti = newJti();
  const session = await Session.create({
    user: user._id,
    currentJti: jti,
    expiresAt: new Date(Date.now() + sessionMaxMs()),
    method,
  });

  // Keep the newest MAX_SESSIONS_PER_USER live sessions; revoke the rest
  const surplus = await Session.find({ user: user._id, revokedAt: null })
    .sort({ createdAt: -1, _id: -1 })
    .skip(MAX_SESSIONS_PER_USER)
    .select('_id')
    .lean();
  if (surplus.length) {
    await Session.updateMany(
      { _id: { $in: surplus.map((s) => s._id) }, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: 'too-many-sessions' } }
    );
  }

  return {
    token: signAccessToken(user._id, session._id),
    refreshToken: signRefreshToken(session, jti),
    sessionId: String(session._id),
  };
};

/**
 * Reads an access token. Refresh tokens, tokens from before sessions existed and tokens signed
 * with anything else are refused.
 * @returns {{ userId: string, sessionId: string }}
 * @throws {jwt.JsonWebTokenError|jwt.TokenExpiredError|SessionError}
 */
const verifyAccessToken = (token) => {
  const payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: [ALGORITHM] });
  if (payload.typ !== 'access' || typeof payload.sid !== 'string' || typeof payload.id !== 'string') {
    throw new SessionError('Not authorized, token failed');
  }
  return { userId: payload.id, sessionId: payload.sid };
};

/**
 * The session while it exists, belongs to the user, is not revoked and has not expired, else null.
 * The caller also checks it against the user's sessionsValidAfter (sessionValidForUser).
 */
const findActiveSession = async (sessionId, userId) => {
  try {
    return await Session.findOne({ _id: sessionId, user: userId, revokedAt: null, expiresAt: { $gt: new Date() } })
      .select('createdAt')
      .lean();
  } catch (error) {
    if (error.name === 'CastError') return null;
    throw error;
  }
};

/** False when the session began before the user's sessionsValidAfter (the account changed hands). */
const sessionValidForUser = (sessionCreatedAt, user) =>
  !user?.sessionsValidAfter || new Date(sessionCreatedAt) >= new Date(user.sessionsValidAfter);

const readRefreshToken = (refreshToken, { ignoreExpiration = false } = {}) => {
  let payload;
  try {
    payload = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET, {
      algorithms: [ALGORITHM],
      ignoreExpiration,
    });
  } catch {
    throw new SessionError(SESSION_ENDED);
  }
  if (
    payload.typ !== 'refresh' ||
    typeof payload.sid !== 'string' ||
    typeof payload.jti !== 'string' ||
    typeof payload.id !== 'string'
  ) {
    throw new SessionError(SESSION_ENDED);
  }
  return payload;
};

/**
 * Exchanges a refresh token for a new access token and a new refresh token.
 * The old refresh token stops working (after a short grace period for a second tab). Presenting
 * a refresh token older than that revokes the session: someone else has a copy.
 * @returns {Promise<{ token: string, refreshToken: string, userId: string, sessionId: string }>}
 * @throws {SessionError} 401 when the session is over or the token is not the current one
 */
const rotateRefreshToken = async (refreshToken) => {
  const payload = readRefreshToken(refreshToken);
  const now = new Date();
  const jti = newJti();

  let session;
  try {
    session = await Session.findOneAndUpdate(
      { _id: payload.sid, user: payload.id, currentJti: payload.jti, revokedAt: null, expiresAt: { $gt: now } },
      { $set: { previousJti: payload.jti, currentJti: jti, rotatedAt: now, lastUsedAt: now } },
      { returnDocument: 'after' }
    );
  } catch (error) {
    if (error.name === 'CastError') throw new SessionError(SESSION_ENDED);
    throw error;
  }

  let currentJti = jti;
  if (!session) {
    session = await Session.findOne({ _id: payload.sid, user: payload.id });
    if (!session || session.revokedAt || session.expiresAt <= now) throw new SessionError(SESSION_ENDED);

    const justReplaced =
      session.previousJti === payload.jti && session.rotatedAt && now - session.rotatedAt <= ROTATION_GRACE_MS;
    if (!justReplaced) {
      await Session.updateOne(
        { _id: session._id, revokedAt: null },
        { $set: { revokedAt: now, revokedReason: 'refresh-token-reuse' } }
      );
      logger.warn(`Refresh token reuse: session ${session._id} of user ${session.user} revoked`);
      throw new SessionError(SESSION_ENDED);
    }
    // A second tab refreshed with the same token a moment later: it joins the current token
    currentJti = session.currentJti;
  }

  return {
    token: signAccessToken(session.user, session._id),
    refreshToken: signRefreshToken(session, currentJti),
    userId: String(session.user),
    sessionId: String(session._id),
    sessionCreatedAt: session.createdAt,
  };
};

/**
 * Ends the session a refresh token belongs to, even an expired one. Unknown or forged tokens are
 * ignored: logging out always succeeds.
 * @returns {Promise<boolean>} true when a live session was revoked
 */
const revokeByRefreshToken = async (refreshToken) => {
  let payload;
  try {
    payload = readRefreshToken(refreshToken, { ignoreExpiration: true });
  } catch {
    return false;
  }
  return revokeSession(payload.sid, 'logout', payload.id);
};

/** Ends one session. @returns {Promise<boolean>} true when a live session was revoked */
const revokeSession = async (sessionId, reason, userId) => {
  try {
    const filter = { _id: sessionId, revokedAt: null };
    if (userId) filter.user = userId;
    const result = await Session.updateOne(filter, { $set: { revokedAt: new Date(), revokedReason: reason } });
    return result.modifiedCount === 1;
  } catch (error) {
    if (error.name === 'CastError') return false;
    throw error;
  }
};

/**
 * Ends every session of a user, except `exceptSessionId` when given (the device that asked).
 * @returns {Promise<number>} how many sessions were revoked
 */
const revokeUserSessions = async (userId, { reason, exceptSessionId } = {}) => {
  const filter = { user: userId, revokedAt: null };
  if (exceptSessionId) filter._id = { $ne: exceptSessionId };
  const result = await Session.updateMany(filter, { $set: { revokedAt: new Date(), revokedReason: reason } });
  return result.modifiedCount;
};

module.exports = {
  SessionError,
  SESSION_ENDED,
  ROTATION_GRACE_MS,
  MAX_SESSIONS_PER_USER,
  durationSeconds,
  createSession,
  verifyAccessToken,
  findActiveSession,
  sessionValidForUser,
  rotateRefreshToken,
  revokeByRefreshToken,
  revokeSession,
  revokeUserSessions,
};
