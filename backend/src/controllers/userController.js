const User = require('../models/User');
const Order = require('../models/Order');
const logger = require('../utils/logger');
const { escapeRegex, parsePagination } = require('../utils/queryHelpers');
const { generateRandomToken, hashToken } = require('../utils/tokenUtils');
const { sendVerificationEmail } = require('../utils/emailService');
const { runInBackground } = require('../utils/backgroundTask');
const { revokeUserSessions } = require('../utils/sessions');
const normalizeEmail = require('validator/lib/normalizeEmail');
const bcrypt = require('bcrypt');

const { USER_ROLES } = User;
const STAFF_ROLES = ['admin', 'staff'];
const USER_SORT_FIELDS = ['createdAt', 'updatedAt', 'fullName', 'email', 'role'];

/**
 * @desc    Get all users with filters (admin only)
 * @route   GET /api/users
 * @access  Private/Admin
 */
exports.getAllUsers = async (req, res, next) => {
  try {
  const { role, isActive, search, sortBy = 'createdAt', order = 'desc' } = req.query;
  const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 20 });

  const query = {};

  // Role filter
  if (typeof role === 'string' && USER_ROLES.includes(role)) {
    query.role = role;
  }

  // Active status filter
  if (isActive !== undefined) {
    query.isActive = isActive === 'true';
  }

  // Search by name or email
  const pattern = escapeRegex(search);
  if (pattern) {
    query.$or = [
      { fullName: { $regex: pattern, $options: 'i' } },
      { email: { $regex: pattern, $options: 'i' } },
      { phone: { $regex: pattern, $options: 'i' } },
    ];
  }

  const sortOrder = order === 'desc' ? -1 : 1;
  const sortField = USER_SORT_FIELDS.includes(sortBy) ? sortBy : 'createdAt';

  const [users, total] = await Promise.all([
    User.find(query)
      .select('-password')
      .sort({ [sortField]: sortOrder })
      .limit(limit)
      .skip(skip)
      .lean(),
    User.countDocuments(query),
  ]);

  res.status(200).json({
    success: true,
    data: {
      users,
      pagination: {
        current: page,
        pages: Math.ceil(total / limit),
        total,
        limit,
      },
    },
  });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get user by ID with stats (admin only)
 * @route   GET /api/users/:id
 * @access  Private/Admin
 */
exports.getUserById = async (req, res, next) => {
  try {
  const user = await User.findById(req.params.id)
    .select('-password')
    .lean();

  if (!user) {
    res.status(404);
    throw new Error('User not found');
  }

  // Get user's order statistics
  const orderStats = await Order.aggregate([
    { $match: { user: user._id } },
    {
      $group: {
        _id: null,
        totalOrders: { $sum: 1 },
        totalSpent: { $sum: '$totalAmount' },
        completedOrders: {
          $sum: { $cond: [{ $eq: ['$orderStatus', 'delivered'] }, 1, 0] },
        },
      },
    },
  ]);

  const stats = orderStats[0] || {
    totalOrders: 0,
    totalSpent: 0,
    completedOrders: 0,
  };

  // Get recent orders
  const recentOrders = await Order.find({ user: user._id })
    .sort({ createdAt: -1 })
    .limit(5)
    .select('orderNumber totalAmount orderStatus paymentStatus createdAt')
    .lean();

  res.status(200).json({
    success: true,
    data: {
      user,
      stats,
      recentOrders,
    },
  });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Create new user (admin/staff) - admin only
 * @route   POST /api/users
 * @access  Private/Admin
 */
exports.createUser = async (req, res, next) => {
  try {
  const { email, fullName, phone, password, role, isActive } = req.body;

  // Check if user already exists
  const existingUser = await User.findOne({ email });
  if (existingUser) {
    res.status(400);
    throw new Error('User with this email already exists');
  }

  // Only allow creating admin/staff users through this endpoint
  if (!STAFF_ROLES.includes(role)) {
    res.status(400);
    throw new Error('Can only create admin or staff users through this endpoint');
  }

  const user = await User.create({
    email,
    fullName,
    phone,
    password,
    role,
    isActive: isActive === undefined ? true : isActive,
    isVerified: true, // Admin-created users are pre-verified
  });

  const userResponse = user.toObject();
  delete userResponse.password;

  res.status(201).json({
    success: true,
    data: userResponse,
  });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update user (admin only)
 * @route   PUT /api/users/:id
 * @access  Private/Admin
 */
exports.updateUser = async (req, res, next) => {
  try {
  const { fullName, email, phone, role, isActive } = req.body;
  // The admin UI sends isEmailVerified; the schema field is isVerified
  const isVerified = req.body.isVerified ?? req.body.isEmailVerified;

  const user = await User.findById(req.params.id).select('+googleId');

  if (!user) {
    res.status(404);
    throw new Error('User not found');
  }

  if (role !== undefined && !USER_ROLES.includes(role)) {
    res.status(400);
    throw new Error(`Role must be one of: ${USER_ROLES.join(', ')}`);
  }

  // Prevent admin from demoting themselves
  if (user._id.toString() === req.user._id.toString() && role !== undefined && role !== 'admin') {
    res.status(400);
    throw new Error('Cannot change your own admin role');
  }

  // Update allowed fields
  let emailChanged = false;
  if (fullName) user.fullName = fullName;
  // The form sends back the address it loaded; an account from before normalisation may hold
  // the un-normalised form of the same address, which is not a change
  if (email && email !== user.email && email !== normalizeEmail(user.email || '')) {
    // A new address is unproven, and links sent to the old one must stop working
    user.email = email;
    emailChanged = true;
    user.isVerified = false;
    user.verificationToken = undefined;
    user.verificationTokenExpires = undefined;
    user.verificationEmail = undefined;
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    user.resetPasswordEmail = undefined;
    // A Google link was made for the old address
    user.googleId = undefined;
  }
  if (phone) user.phone = phone;
  if (role && role !== user.role) {
    user.role = role;
    // A role change ends every session of the account in the same save: tokens issued for the
    // old role stop working at once
    user.sessionsValidAfter = new Date();
  }
  // Staff and admin accounts never sign in with Google
  if (user.role !== 'customer') user.googleId = undefined;
  if (isActive !== undefined) user.isActive = isActive;
  // A new address starts unverified; the form's verified flag (sent with every save) cannot vouch for it
  if (isVerified !== undefined && !emailChanged) user.isVerified = isVerified;

  await user.save();
  if (isActive === false) await revokeUserSessions(user._id, { reason: 'deactivated' });

  const userResponse = user.toObject();
  delete userResponse.password;
  delete userResponse.googleId;

  res.status(200).json({
    success: true,
    data: userResponse,
  });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Toggle user active status (admin only)
 * @route   PATCH /api/users/:id/toggle-status
 * @access  Private/Admin
 */
exports.toggleUserStatus = async (req, res, next) => {
  try {
  const user = await User.findById(req.params.id);

  if (!user) {
    res.status(404);
    throw new Error('User not found');
  }

  // Prevent admin from deactivating themselves
  if (user._id.toString() === req.user._id.toString()) {
    res.status(400);
    throw new Error('Cannot deactivate your own account');
  }

  user.isActive = !user.isActive;
  await user.save();
  if (!user.isActive) await revokeUserSessions(user._id, { reason: 'deactivated' });

  res.status(200).json({
    success: true,
    data: {
      userId: user._id,
      isActive: user.isActive,
    },
  });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Delete user (admin only)
 * @route   DELETE /api/users/:id
 * @access  Private/Admin
 */
exports.deleteUser = async (req, res, next) => {
  try {
  const user = await User.findById(req.params.id);

  if (!user) {
    res.status(404);
    throw new Error('User not found');
  }

  // Prevent admin from deleting themselves
  if (user._id.toString() === req.user._id.toString()) {
    res.status(400);
    throw new Error('Cannot delete your own account');
  }

  // Check if user has orders
  const orderCount = await Order.countDocuments({ user: user._id });
  if (orderCount > 0) {
    res.status(400);
    throw new Error(
      `Cannot delete user with ${orderCount} orders. Deactivate instead.`
    );
  }

  await user.deleteOne();

  res.status(200).json({
    success: true,
    data: {
      message: 'User deleted successfully',
    },
  });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get user statistics (admin only)
 * @route   GET /api/users/stats
 * @access  Private/Admin
 */
exports.getUserStats = async (req, res, next) => {
  try {
  const stats = await User.aggregate([
    {
      $facet: {
        totalByRole: [
          {
            $group: {
              _id: '$role',
              count: { $sum: 1 },
            },
          },
        ],
        activeVsInactive: [
          {
            $group: {
              _id: '$isActive',
              count: { $sum: 1 },
            },
          },
        ],
        verifiedVsUnverified: [
          {
            $group: {
              _id: '$isVerified',
              count: { $sum: 1 },
            },
          },
        ],
        recentSignups: [
          {
            $match: {
              createdAt: {
                $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000), // Last 30 days
              },
            },
          },
          {
            $group: {
              _id: {
                $dateToString: { format: '%Y-%m-%d', date: '$createdAt' },
              },
              count: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
          { $limit: 30 },
        ],
      },
    },
  ]);

  res.status(200).json({
    success: true,
    data: stats[0],
  });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get current user profile
 * @route   GET /api/users/profile
 * @access  Private
 */
exports.getProfile = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('-password');
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    res.status(200).json({
      success: true,
      data: { user },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * True when a profile update asks for a different email than the account has.
 * Accounts made before normalisation may hold the un-normalised form of the same address.
 */
const isEmailChange = (req) => {
  const { email } = req.body || {};
  if (email === undefined || !req.user) return false;
  return email !== req.user.email && email !== normalizeEmail(req.user.email || '');
};
exports.isEmailChange = isEmailChange;

/**
 * @desc    Update current user profile
 * @route   PUT /api/users/profile
 * @access  Private
 */
exports.updateProfile = async (req, res, next) => {
  try {
    // email arrives trimmed and normalised by the route's validator, like at registration
    const { fullName, email, phone, currentPassword } = req.body;

    const update = {};
    if (fullName !== undefined) update.fullName = fullName;
    if (phone !== undefined) update.phone = phone;

    let verificationToken = null;
    let verified = null;
    const emailChanged = isEmailChange(req);
    if (emailChanged) {
      // Changing the login email needs the current password, so a stolen session cannot take the account over
      if (typeof currentPassword !== 'string' || !currentPassword) {
        return res.status(400).json({
          success: false,
          message: 'Enter your current password to change your email',
          errors: [{ field: 'currentPassword', message: 'Current password is required to change email' }],
        });
      }
      const withPassword = await User.findById(req.user._id).select('+password');
      if (!withPassword || !(await withPassword.matchPassword(currentPassword))) {
        return res.status(401).json({ success: false, message: 'Current password is incorrect' });
      }
      // The write below applies only if the password checked and the session cut-off are still
      // the stored ones (an account taken over meanwhile is not changed)
      verified = { password: withPassword.password, sessionsValidAfter: withPassword.sessionsValidAfter ?? null };

      const emailExists = await User.findOne({ email, _id: { $ne: req.user._id } });
      if (emailExists) {
        return res.status(400).json({
          success: false,
          message: 'Email already in use',
        });
      }
      // A new address must be proven again before the account can order
      verificationToken = generateRandomToken();
      update.email = email;
      update.isVerified = false;
      update.verificationToken = hashToken(verificationToken);
      update.verificationTokenExpires = Date.now() + 24 * 60 * 60 * 1000;
      update.verificationEmail = email;
      // A reset link sent to the old address must not work on the new one
      // and a Google link made for the old address goes too
      update.$unset = { resetPasswordToken: 1, resetPasswordExpires: 1, resetPasswordEmail: 1, googleId: 1 };
    }

    const user = await User.findOneAndUpdate({ _id: req.user._id, ...(verified ?? {}) }, update, {
      returnDocument: 'after',
      runValidators: true,
    }).select('-password');

    if (!user && verified) {
      return res.status(401).json({ success: false, message: 'Your account changed meanwhile. Please sign in again.' });
    }

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    if (verificationToken) {
      const verificationUrl = `${process.env.FRONTEND_URL}/verify-email?token=${verificationToken}`;
      runInBackground('Verification email after email change', () =>
        sendVerificationEmail({ email: user.email, name: user.fullName }, verificationToken, verificationUrl)
      );
      logger.info(`User ${user._id} changed email; verification required again`);
    }

    res.status(200).json({
      success: true,
      data: { user },
      message: emailChanged
        ? 'Profile updated. Please verify your new email address.'
        : 'Profile updated successfully',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Change user password
 * @route   PUT /api/users/change-password
 * @access  Private
 */
exports.changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;

    // Validation
    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Please provide current and new password',
      });
    }

    // Get user with password
    const user = await User.findById(req.user._id).select('+password');

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    // Check current password
    const isPasswordMatch = await user.matchPassword(currentPassword);
    
    if (!isPasswordMatch) {
      return res.status(401).json({
        success: false,
        message: 'Current password is incorrect',
      });
    }

    // Update password, only if the password just checked and the session cut-off are still the
    // stored ones (an account taken over or changed meanwhile is not touched). A reset link
    // issued before this change stops working.
    const written = await User.updateOne(
      { _id: user._id, password: user.password, sessionsValidAfter: user.sessionsValidAfter ?? null },
      {
        $set: { password: await bcrypt.hash(newPassword, User.bcryptRounds()) },
        $unset: { resetPasswordToken: 1, resetPasswordExpires: 1, resetPasswordEmail: 1 },
      }
    );
    if (written.modifiedCount !== 1) {
      return res.status(401).json({ success: false, message: 'Your account changed meanwhile. Please sign in again.' });
    }

    // Every other device is signed out; this one stays signed in
    const ended = await revokeUserSessions(user._id, { reason: 'password-change', exceptSessionId: req.sessionId });

    res.status(200).json({
      success: true,
      message:
        ended > 0
          ? 'Password changed. You have been signed out on your other devices.'
          : 'Password changed successfully',
    });
  } catch (error) {
    next(error);
  }
};
