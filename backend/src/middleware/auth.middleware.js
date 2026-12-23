const jwt = require('jsonwebtoken');
const User = require('../models/User');

// Protect routes - verify JWT token
const protect = async (req, res, next) => {
  let token;

  // Check for token in Authorization header
  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    try {
      // Get token from header
      token = req.headers.authorization.split(' ')[1];

      // Verify token
      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      // Get user from the token
      req.user = await User.findById(decoded.id).select('-password');

      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: 'User not found',
        });
      }

      if (!req.user.isActive) {
        return res.status(401).json({
          success: false,
          message: 'User account is deactivated',
        });
      }

      next();
    } catch (error) {
      return res.status(401).json({
        success: false,
        message: error.name === 'TokenExpiredError' 
          ? 'Token expired' 
          : 'Not authorized, token failed',
      });
    }
  } else {
    return res.status(401).json({
      success: false,
      message: 'Not authorized, no token',
    });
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
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return next();
  try {
    const decoded = jwt.verify(header.split(' ')[1], process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select('-password');
    if (user && user.isActive) req.user = user;
  } catch {
    // An invalid or expired token is treated as anonymous
  }
  return next();
};

module.exports = { protect, admin, adminOnly, optionalAuth, isPanelUser, PANEL_ROLES };
