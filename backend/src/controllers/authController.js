const bcrypt = require('bcrypt');
const User = require('../models/User');
const { generateRandomToken, hashToken } = require('../utils/tokenUtils');
const logger = require('../utils/logger');
const { sendWelcomeEmail, sendPasswordReset, sendVerificationEmail } = require('../utils/emailService');
const { isMailConfigured } = require('../config/email');
const { runInBackground } = require('../utils/backgroundTask');
const {
  issueDeviceToken,
  forgetUnknownAccount,
  recordLoginSuccess,
  clearLoginAttempts,
} = require('../middleware/loginThrottle');
const {
  createSession,
  rotateRefreshToken,
  revokeByRefreshToken,
  revokeSession,
  revokeUserSessions,
} = require('../utils/sessions');

let dummyHashPromise = null;

/**
 * A bcrypt hash of nothing in particular, at the current cost. Login compares against it when
 * the email has no account, so an unknown email takes as long to refuse as a wrong password and
 * response times do not reveal which emails have accounts.
 */
const dummyHash = () => {
  if (!dummyHashPromise) {
    dummyHashPromise = bcrypt.hash(generateRandomToken(), User.bcryptRounds());
  }
  return dummyHashPromise;
};

let warnedAutoVerifyInProduction = false;

/**
 * Re-hashes a password stored at a lower bcrypt cost, while the plain password is at hand.
 * The write applies only if the stored hash is still the one just checked, so a password changed
 * meanwhile is never overwritten, and it skips validation, so an old password shorter than
 * today's minimum still upgrades. A failure is logged and never fails the login.
 * @returns {Promise<string|null>} the new hash when it was written
 */
const upgradeHashIfWeak = async (user, password) => {
  if (!user.passwordNeedsRehash()) return null;
  try {
    const newHash = await bcrypt.hash(password, User.bcryptRounds());
    const result = await User.updateOne({ _id: user._id, password: user.password }, { $set: { password: newHash } });
    return result.modifiedCount === 1 ? newHash : null;
  } catch (error) {
    logger.error(`Password re-hash failed for user ${user._id}: ${error.message}`);
    return null;
  }
};

/**
 * AUTO_VERIFY_EMAIL=true marks new accounts verified at once, for dev and staging where mail
 * does not deliver. It is refused in production, where it would let anyone order from any address.
 */
const shouldAutoVerifyEmail = () => {
  if (process.env.AUTO_VERIFY_EMAIL !== 'true') return false;
  if (process.env.NODE_ENV === 'production') {
    if (!warnedAutoVerifyInProduction) {
      logger.warn('AUTO_VERIFY_EMAIL=true is ignored in production: new accounts must verify their email');
      warnedAutoVerifyInProduction = true;
    }
    return false;
  }
  return true;
};

const PASSWORD_RESET_RESPONSE = {
  success: true,
  message: 'If an account exists with that email, a password reset link has been sent.',
};

// @desc    Register new user
// @route   POST /api/auth/register
// @access  Public
const register = async (req, res, next) => {
  try {
    const { fullName, email, password, phone } = req.body;

    // Check if user already exists
    const userExists = await User.findOne({ email });
    if (userExists) {
      // Signup cannot hide that an email has an account without making every new shopper wait
      // for a verification email before signing in; the per-IP signup limit slows any scan
      res.status(400);
      throw new Error('This email cannot be used to create an account. If it is yours, log in or reset your password.');
    }

    const autoVerify = shouldAutoVerifyEmail();
    const verificationToken = autoVerify ? null : generateRandomToken();

    // Create user, with its verification token, in one write
    const user = await User.create({
      fullName,
      email,
      password,
      phone,
      isVerified: autoVerify,
      ...(verificationToken
        ? {
            verificationToken: hashToken(verificationToken),
            verificationTokenExpires: Date.now() + 24 * 60 * 60 * 1000, // 24 hours
          }
        : {}),
    });

    // Emails go out in the background: a slow or broken mail server must not hold up signup
    if (verificationToken) {
      const verificationUrl = `${process.env.FRONTEND_URL}/verify-email?token=${verificationToken}`;
      runInBackground('Verification email', () =>
        sendVerificationEmail({ email: user.email, name: user.fullName }, verificationToken, verificationUrl)
      );
    }
    runInBackground('Welcome email', () => sendWelcomeEmail({ email: user.email, name: user.fullName }));

    logger.info(`New user registered: ${user._id}${autoVerify ? ' (auto-verified)' : ''}`);

    const session = await createSession(user, { method: 'register' });
    res.status(201).json({
      success: true,
      message: autoVerify
        ? 'Registration successful.'
        : 'Registration successful. Please check your email to verify your account.',
      data: {
        user: {
          id: user._id,
          fullName: user.fullName,
          email: user.email,
          role: user.role,
          isVerified: user.isVerified,
        },
        token: session.token,
        refreshToken: session.refreshToken,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Login user
// @route   POST /api/auth/login
// @access  Public
const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    const user = await User.findOne({ email }).select('+password');
    // The same work and the same answer whether the email is unknown or the password is wrong
    const isPasswordMatch = user
      ? await user.matchPassword(password)
      : (await bcrypt.compare(password, await dummyHash()), false);
    if (!user || !isPasswordMatch) {
      // The attempt was counted on arrival (loginThrottle); only real accounts keep it
      if (!user) forgetUnknownAccount(email);
      res.status(401);
      throw new Error('Invalid email or password');
    }

    // Check if user is active
    if (!user.isActive) {
      res.status(403);
      throw new Error('Your account has been deactivated. Please contact support.');
    }

    const verifiedHash = user.password;
    const upgradedHash = await upgradeHashIfWeak(user, password);
    const session = await createSession(user, { method: 'password' });

    // The password may have changed between the check above and the session starting (a reset or
    // change in another request, which revokes only the sessions that existed). If the stored hash
    // is no longer the one this login matched, this session belongs to the old password: end it.
    const current = await User.findById(user._id).select('+password').lean();
    if (!current || (current.password !== verifiedHash && current.password !== upgradedHash)) {
      await revokeSession(session.sessionId, 'password-changed-during-login');
      res.status(401);
      throw new Error('Invalid email or password');
    }

    recordLoginSuccess(email, req);
    logger.info(`User logged in: ${user._id}`);
    res.status(200).json({
      success: true,
      message: 'Login successful',
      data: {
        user: {
          id: user._id,
          fullName: user.fullName,
          email: user.email,
          role: user.role,
          isVerified: user.isVerified,
          avatar: user.avatar,
        },
        token: session.token,
        refreshToken: session.refreshToken,
        // Sent back with the next login, it lets this device past the per-account login queue
        deviceToken: issueDeviceToken(user.email),
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get current user
// @route   GET /api/auth/me
// @access  Private
const getMe = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);

    res.status(200).json({
      success: true,
      data: {
        user: {
          id: user._id,
          fullName: user.fullName,
          email: user.email,
          phone: user.phone,
          role: user.role,
          isVerified: user.isVerified,
          avatar: user.avatar,
          addresses: user.addresses,
          wishlist: user.wishlist,
          createdAt: user.createdAt,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Refresh access token
// @route   POST /api/auth/refresh-token
// @access  Public
const refreshToken = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;

    // Rotates the token: the one sent stops working, and sending it again later ends the session
    const rotated = await rotateRefreshToken(refreshToken);
    const user = await User.findById(rotated.userId);

    if (!user) {
      await revokeSession(rotated.sessionId, 'user-deleted');
      res.status(401);
      throw new Error('User not found');
    }

    if (!user.isActive) {
      await revokeSession(rotated.sessionId, 'user-deactivated');
      res.status(403);
      throw new Error('Account is deactivated');
    }

    res.status(200).json({
      success: true,
      data: {
        token: rotated.token,
        refreshToken: rotated.refreshToken,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Log out: end this device's session
// @route   POST /api/auth/logout
// @access  Public (the refresh token, or the Bearer access token, names the session)
// Request:  { refreshToken? }  Always answers 200, so a repeated or late logout is harmless.
const logout = async (req, res, next) => {
  try {
    const { refreshToken } = req.body || {};
    let revoked = false;
    if (typeof refreshToken === 'string' && refreshToken) {
      revoked = await revokeByRefreshToken(refreshToken);
    }
    if (!revoked && req.user && req.sessionId) {
      await revokeSession(req.sessionId, 'logout', req.user._id);
    }
    res.status(200).json({ success: true, message: 'Logged out' });
  } catch (error) {
    next(error);
  }
};

// @desc    Request password reset
// @route   POST /api/auth/forgot-password
// @access  Public
const forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body;

    const user = await User.findOne({ email });

    // Same answer whether or not the account exists, and whether or not the mail goes out,
    // so the endpoint cannot be used to find out which emails have accounts
    if (user && user.isActive) {
      const resetToken = generateRandomToken();
      user.resetPasswordToken = hashToken(resetToken);
      user.resetPasswordExpires = Date.now() + 60 * 60 * 1000; // 1 hour
      user.resetPasswordEmail = user.email;
      await user.save();

      const resetUrl = `${process.env.FRONTEND_URL}/reset-password?token=${resetToken}`;
      runInBackground('Password reset email', () =>
        sendPasswordReset({ email: user.email, name: user.fullName }, resetToken, resetUrl)
      );
    }

    res.status(200).json(PASSWORD_RESET_RESPONSE);
  } catch (error) {
    next(error);
  }
};

// @desc    Reset password
// @route   POST /api/auth/reset-password
// @access  Public
const resetPassword = async (req, res, next) => {
  try {
    const { token, newPassword } = req.body;

    if (!token || !newPassword) {
      res.status(400);
      throw new Error('Token and new password are required');
    }

    // Find user by reset token
    const hashedToken = hashToken(token);
    const user = await User.findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpires: { $gt: Date.now() },
    }).select('+resetPasswordEmail');

    if (!user) {
      res.status(400);
      throw new Error('Invalid or expired reset token');
    }

    // The link proves the inbox it was sent to. Only if that is still the account's address does
    // the reset verify the email too (an email change since then clears the token anyway).
    const linkReachedCurrentEmail = Boolean(user.resetPasswordEmail) && user.resetPasswordEmail === user.email;
    user.password = newPassword;
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    user.resetPasswordEmail = undefined;
    if (linkReachedCurrentEmail) {
      user.isVerified = true;
      user.verificationToken = undefined;
      user.verificationTokenExpires = undefined;
    }
    await user.save();
    clearLoginAttempts(user.email);

    // Whoever knew the old password is signed out everywhere
    const ended = await revokeUserSessions(user._id, { reason: 'password-reset' });
    logger.info(`Password reset for user ${user._id}; ${ended} session(s) ended`);

    res.status(200).json({
      success: true,
      message: 'Password reset successful. You can now login with your new password.',
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Verify email
// @route   GET /api/auth/verify-email/:token
// @access  Public
const verifyEmail = async (req, res, next) => {
  try {
    const { token } = req.params;

    const hashedToken = hashToken(token);
    const user = await User.findOne({
      verificationToken: hashedToken,
      verificationTokenExpires: { $gt: Date.now() },
    });

    if (!user) {
      res.status(400);
      throw new Error('Invalid or expired verification token');
    }

    user.isVerified = true;
    user.verificationToken = undefined;
    user.verificationTokenExpires = undefined;
    await user.save();

    logger.info(`Email verified for user ${user._id}`);

    res.status(200).json({
      success: true,
      message: 'Email verified successfully!',
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Resend verification email
// @route   POST /api/auth/resend-verification
// @access  Private
const resendVerificationEmail = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);

    if (!user) {
      res.status(404);
      throw new Error('User not found');
    }

    if (user.isVerified) {
      res.status(400);
      throw new Error('Email is already verified');
    }

    if (!isMailConfigured()) {
      logger.error('Verification email not sent: mail is not configured (EMAIL_HOST, EMAIL_USER, EMAIL_PASS)');
      res.status(503);
      throw new Error('Email is not available right now. Please try again later or contact us.');
    }

    // Generate new verification token
    const verificationToken = generateRandomToken();
    user.verificationToken = hashToken(verificationToken);
    user.verificationTokenExpires = Date.now() + 24 * 60 * 60 * 1000; // 24 hours
    await user.save();

    // Send verification email
    const verificationUrl = `${process.env.FRONTEND_URL}/verify-email?token=${verificationToken}`;
    try {
      await sendVerificationEmail(
        { email: user.email, name: user.fullName },
        verificationToken,
        verificationUrl
      );
      logger.info(`Verification email resent to user ${user._id}`);
      
      res.status(200).json({
        success: true,
        message: 'Verification email sent successfully. Please check your inbox.',
      });
    } catch (emailError) {
      logger.error(`Failed to resend verification email to user ${user._id}: ${emailError.message}`);
      res.status(500);
      throw new Error('Failed to send verification email. Please try again later.');
    }
  } catch (error) {
    next(error);
  }
};

module.exports = {
  register,
  login,
  getMe,
  refreshToken,
  logout,
  forgotPassword,
  resetPassword,
  verifyEmail,
  resendVerificationEmail,
};
