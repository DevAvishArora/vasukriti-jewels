const User = require('../models/User');
const { verifyAccessToken, findActiveSession, sessionValidForUser, SESSION_ENDED } = require('../utils/sessions');

const unauthorized = (res, message) => res.status(401).json({ success: false, message });

/**
 * Reads the Bearer access token and loads its user, checking the session it belongs to is still
 * live (not logged out, not ended by a password change or reset).
 * @returns {Promise<{ user?: object, sessionId?: string, error?: string }>}
 */
const authenticate = async (header) => {
  if (!header || !header.startsWith('Bearer ')) return { error: 'Not authorized, no token' };
  let claims;
  try {
    claims = verifyAccessToken(header.slice('Bearer '.length).trim());
  } catch (error) {
    return { error: error.name === 'TokenExpiredError' ? 'Token expired' : 'Not authorized, token failed' };
  }
  let user;
  let session;
  try {
    [user, session] = await Promise.all([
      User.findById(claims.userId).select('-password'),
      findActiveSession(claims.sessionId, claims.userId),
    ]);
  } catch (error) {
    if (error.name === 'CastError') return { error: 'Not authorized, token failed' };
    throw error;
  }
  if (!user) return { error: 'User not found' };
  if (!session || !sessionValidForUser(session.createdAt, user)) return { error: SESSION_ENDED };
  if (!user.isActive) return { error: 'User account is deactivated' };
  return { user, sessionId: claims.sessionId };
};

// Protect routes - verify JWT token and its session
const protect = async (req, res, next) => {
  try {
    const { user, sessionId, error } = await authenticate(req.headers.authorization);
    if (error) return unauthorized(res, error);
    req.user = user;
    req.sessionId = sessionId;
    return next();
  } catch (error) {
    return next(error);
  }
};

/**
 * Roles that may use the admin panel. 'staff' runs the shop (catalogue, orders, CMS)
 * but cannot manage users or settings: those routes use adminOnly.
 */
const PANEL_ROLES = ['admin', 'staff'];

const isPanelUser = (user) => Boolean(user && PANEL_ROLES.includes(user.role));

// Admin panel middleware: admin or staff
const admin = (req, res, next) => {
  if (isPanelUser(req.user)) {
    return next();
  }
  return res.status(403).json({
    success: false,
    message: 'Not authorized as admin',
  });
};

// Admin-only middleware: user management and store settings
const adminOnly = (req, res, next) => {
  if (req.user && req.user.role === 'admin') {
    return next();
  }
  return res.status(403).json({
    success: false,
    message: 'Not authorized as admin',
  });
};

/**
 * Sets req.user when a valid, active user's Bearer token is present, and otherwise carries on
 * as an anonymous request. Never fails the request: public routes use it to show admins more.
 */
const optionalAuth = async (req, res, next) => {
  try {
    const { user, sessionId } = await authenticate(req.headers.authorization);
    if (user) {
      req.user = user;
      req.sessionId = sessionId;
    }
  } catch {
    // Any failure to read the token is treated as anonymous
  }
  return next();
};

module.exports = { protect, admin, adminOnly, optionalAuth, isPanelUser, PANEL_ROLES };
