const bcrypt = require('bcrypt');
const mongoose = require('mongoose');
const User = require('../models/User');
const { generateRandomToken, hashToken } = require('../utils/tokenUtils');
const logger = require('../utils/logger');
const crypto = require('crypto');
const { sendWelcomeEmail, sendPasswordReset, sendVerificationEmail, sendLoginCode } = require('../utils/emailService');
const { isMailConfigured } = require('../config/email');
const { runInBackground } = require('../utils/backgroundTask');
const { verifyGoogleIdToken, googleOwnsAddress } = require('../utils/googleAuth');
const { nameProblem } = require('../utils/nameRules');
const normalizeEmail = require('validator/lib/normalizeEmail');

/**
 * The address to look a Google identity up by: exactly Google's (lower-cased), except Gmail,
 * where dots, a +tag and googlemail.com all reach the same mailbox, as signup stores it.
 */
const accountEmailFor = (identity) => {
  const domain = identity.email.split('@')[1];
  return domain === 'gmail.com' || domain === 'googlemail.com' ? normalizeEmail(identity.email) : identity.email;
};
const { clearLoginFailures, registerWrongLoginCode, PAUSED_MESSAGE } = require('../middleware/loginThrottle');
const {
  createSession,
  rotateRefreshToken,
  revokeByRefreshToken,
  revokeSession,
  revokeUserSessions,
  sessionValidForUser,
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

const LOGIN_CODE_TTL_MS = 10 * 60 * 1000;
const LOGIN_CODE_MAX_ATTEMPTS = 5;
const LOGIN_CODE_RESEND_MS = 60 * 1000;

const hashLoginCode = (userId, code) => hashToken(`${userId}:${String(code).trim()}`);

/**
 * Spends one try of the account's emailed sign-in code and says whether `code` is it. Every
 * attempt during a pause spends a try, right password or not, and the try is counted atomically
 * before the comparison, so parallel guesses share the 5 tries. The code itself is used up only
 * by a complete sign-in (useLoginCode).
 * @returns {Promise<string|null>} the stored code hash when `code` matches it
 */
const tryLoginCode = async (userId, code) => {
  const tried = await User.findOneAndUpdate(
    { _id: userId, loginCodeExpires: { $gt: new Date() }, loginCodeAttempts: { $lt: LOGIN_CODE_MAX_ATTEMPTS } },
    { $inc: { loginCodeAttempts: 1 } },
    { returnDocument: 'after', projection: { loginCodeHash: 1 } }
  ).select('+loginCodeHash');
  if (!tried?.loginCodeHash) return false;
  const expected = Buffer.from(tried.loginCodeHash, 'hex');
  const received = Buffer.from(hashLoginCode(userId, code), 'hex');
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) return null;
  return tried.loginCodeHash;
};

/** True when `code` is the account's live emailed code (unexpired, tries left). Spends nothing. */
const codeMatchesLive = async (userId, code) => {
  const stored = await User.findOne({
    _id: userId,
    loginCodeExpires: { $gt: new Date() },
    loginCodeAttempts: { $lt: LOGIN_CODE_MAX_ATTEMPTS },
  })
    .select('+loginCodeHash')
    .lean();
  if (!stored?.loginCodeHash) return false;
  const expected = Buffer.from(stored.loginCodeHash, 'hex');
  const received = Buffer.from(hashLoginCode(userId, code), 'hex');
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
};

/**
 * The same database work as a code try, changing nothing: used when the password was wrong, so
 * timing does not tell whether it was right.
 */
const mirrorCodeTry = async (userId) => {
  await User.findOneAndUpdate(
    { _id: userId ?? new mongoose.Types.ObjectId(), loginCodeExpires: { $gt: new Date() }, loginCodeAttempts: { $lt: LOGIN_CODE_MAX_ATTEMPTS } },
    { $inc: { loginCodeAttempts: 0 } },
    { returnDocument: 'after', projection: { loginCodeHash: 1 } }
  ).select('+loginCodeHash');
};

/** Uses up a matched code: it works once, even for two requests at the same moment. */
const useLoginCode = async (userId, codeHash) => {
  const used = await User.updateOne(
    { _id: userId, loginCodeHash: codeHash },
    { $unset: { loginCodeHash: 1, loginCodeExpires: 1, loginCodeAttempts: 1 } }
  );
  return used.modifiedCount === 1;
};

const LOGIN_CODE_RESPONSE = {
  success: true,
  message: 'If this email has an account, we have sent it a sign-in code. It works for 10 minutes, with your password.',
};

// @desc    Email a one-time sign-in code (used while password sign-in is paused)
// @route   POST /api/auth/login-code
// @access  Public (rate limited with forgot-password)
// Request:  { email }   Response: always 200 LOGIN_CODE_RESPONSE, so it reveals no account
const requestLoginCode = async (req, res, next) => {
  try {
    const user = await User.findOne({ email: req.body.email }).select(
      '+loginCodeSentAt +loginCodeExpires +loginCodeAttempts'
    );
    const now = Date.now();
    const recentlySent = user?.loginCodeSentAt && now - user.loginCodeSentAt.getTime() < LOGIN_CODE_RESEND_MS;
    // A code already emailed that is unexpired and has tries left stays the one to use: asking
    // again (anyone can) must not cancel it
    const liveCode =
      user?.loginCodeExpires && user.loginCodeExpires.getTime() > now && (user.loginCodeAttempts ?? 0) < LOGIN_CODE_MAX_ATTEMPTS;
    if (user && user.isActive && !recentlySent && !liveCode) {
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      await User.updateOne(
        { _id: user._id },
        {
          $set: {
            loginCodeHash: hashLoginCode(user._id, code),
            loginCodeExpires: new Date(now + LOGIN_CODE_TTL_MS),
            loginCodeAttempts: 0,
            loginCodeSentAt: new Date(now),
          },
        }
      );
      runInBackground('Login code email', () => sendLoginCode({ email: user.email, name: user.fullName }, code));
    }
    res.status(200).json(LOGIN_CODE_RESPONSE);
  } catch (error) {
    next(error);
  }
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
    const isPasswordMatch = user?.password
      ? await user.matchPassword(password)
      : (await bcrypt.compare(password, await dummyHash()), false);
    // While password sign-in is paused, the emailed one-time code is needed as well
    // During a pause the submitted code is checked first, without spending anything. A code that
    // is not the live emailed one counts against the pause's cap of wrong codes (and past it gets
    // the pause answer), so junk codes cannot use up the owner's tries. With the right code the
    // password decides as usual; a try of the code is spent only when the password matched,
    // otherwise a call of the same shape is made, so timing does not tell the password was right.
    let codeOk = true;
    if (req.loginCodeRequired) {
      if (!user || !(await codeMatchesLive(user._id, req.body.code))) {
        if (registerWrongLoginCode(email)) {
          return res.status(429).json({ success: false, code: 'LOGIN_PAUSED', message: PAUSED_MESSAGE });
        }
        codeOk = false;
      } else if (isPasswordMatch) {
        const codeHash = await tryLoginCode(user._id, req.body.code);
        codeOk = Boolean(codeHash) && (await useLoginCode(user._id, codeHash));
      } else {
        await mirrorCodeTry(user._id);
        codeOk = false;
      }
    }
    if (!user || !isPasswordMatch || !codeOk) {
      // loginThrottle counts this 401 against the email, registered or not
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

    // A sign-in with the emailed code (during a pause) lifts the pause
    if (req.loginCodeRequired) clearLoginFailures(email);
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
      },
    });
  } catch (error) {
    next(error);
  }
};

/** The user fields a sign-in answer carries. */
const sessionUser = (user) => ({
  id: user._id,
  fullName: user.fullName,
  email: user.email,
  role: user.role,
  isVerified: user.isVerified,
  avatar: user.avatar,
});

/** What an unverified account's holder may have planted, removed when the real owner proves the address. */
const PLANTED_DETAILS_UNSET = Object.freeze({
  phone: 1,
  avatar: 1,
  loginCodeHash: 1,
  loginCodeExpires: 1,
  loginCodeAttempts: 1,
  loginCodeSentAt: 1,
});

const googleRefusal = (code) =>
  Object.assign(new Error('Please sign in with your email and password.'), { status: 409, code });

/**
 * Finds or creates the customer account for a verified Google identity. Policy:
 *   - Only customer accounts, and only addresses Google is the authority for (Gmail, or a
 *     Workspace account whose hd is the address's domain). Anything else: sign in with email and
 *     password. Staff and admin accounts never sign in with Google.
 *   - An account linked to this Google id must still have the Google address as its email.
 *   - An account with exactly that email: linked if verified. If unverified (someone may have
 *     signed up with the address before its owner), it is taken over in one conditional write:
 *     linked, verified, its password removed and every earlier session invalidated
 *     (sessionsValidAfter, which every token check enforces).
 *   - No account: a new one, verified, with no password ("Forgot password" sets one).
 * @returns {Promise<object>} the user
 */
const userForGoogleIdentity = async (identity, retried = false) => {
  if (!googleOwnsAddress(identity)) throw googleRefusal('GOOGLE_NOT_AUTHORITATIVE');
  const retry = () => {
    if (retried) throw googleRefusal('GOOGLE_RETRY');
    return userForGoogleIdentity(identity, true);
  };
  const email = accountEmailFor(identity);

  const linked = await User.findOne({ googleId: identity.sub });
  if (linked) {
    if (linked.role !== 'customer' || linked.email !== email) throw googleRefusal('GOOGLE_LINK_REFUSED');
    return linked;
  }

  const existing = await User.findOne({ email }).select('+googleId');
  if (existing) {
    if (existing.role !== 'customer' || (existing.googleId && existing.googleId !== identity.sub)) {
      throw googleRefusal('GOOGLE_LINK_REFUSED');
    }
    const update = existing.isVerified
      ? { $set: { googleId: identity.sub } }
      : {
          // Nothing the unverified holder planted survives: details, addresses, wishlist, codes
          $set: {
            googleId: identity.sub,
            isVerified: true,
            sessionsValidAfter: new Date(),
            fullName: nameProblem(identity.name) === null ? identity.name.trim() : 'Vasukriti Customer',
            addresses: [],
            wishlist: [],
          },
          $unset: {
            ...PLANTED_DETAILS_UNSET,
            password: 1,
            verificationToken: 1,
            verificationTokenExpires: 1,
            resetPasswordToken: 1,
            resetPasswordExpires: 1,
            resetPasswordEmail: 1,
          },
        };
    const result = await User.updateOne(
      { _id: existing._id, email, role: 'customer', isVerified: existing.isVerified, googleId: { $exists: false } },
      update
    );
    if (result.modifiedCount !== 1) return retry();
    if (!existing.isVerified) {
      // Already invalid through sessionsValidAfter; revoked too so they disappear from the list
      await revokeUserSessions(existing._id, { reason: 'google-took-over-unverified-account' });
      logger.warn(`Unverified account ${existing._id} claimed by its Google owner; password removed, sessions ended`);
    }
    return User.findById(existing._id);
  }

  const fullName = nameProblem(identity.name) === null ? identity.name.trim() : 'Vasukriti Customer';
  try {
    const created = await User.create({ fullName, email, isVerified: true, googleId: identity.sub });
    logger.info(`New user registered with Google: ${created._id}`);
    runInBackground('Welcome email', () => sendWelcomeEmail({ email: created.email, name: created.fullName }));
    return created;
  } catch (error) {
    // Two first sign-ins at once, or the address registered meanwhile: decide again from scratch
    if (error?.code === 11000) return retry();
    throw error;
  }
};

// @desc    Sign in or sign up with a Google ID token
// @route   POST /api/auth/google
// @access  Public
// Request:  { credential: "<Google ID token>" }
// Response: 200 { success, data: { user, token, refreshToken } }
// Errors:   401 (token refused), 403 (deactivated), 409 (email linked to another Google account),
//           503 (GOOGLE_CLIENT_ID not configured)
const googleLogin = async (req, res, next) => {
  try {
    const identity = await verifyGoogleIdToken(req.body?.credential);
    const user = await userForGoogleIdentity(identity);
    if (!user) {
      res.status(401);
      throw new Error('Google sign-in failed. Please try again.');
    }
    if (!user.isActive) {
      res.status(403);
      throw new Error('Your account has been deactivated. Please contact support.');
    }

    const session = await createSession(user, { method: 'google' });
    // Google proved the owner: a password-sign-in pause on this email no longer applies
    clearLoginFailures(user.email);
    logger.info(`User signed in with Google: ${user._id}`);
    res.status(200).json({
      success: true,
      message: 'Login successful',
      data: { user: sessionUser(user), token: session.token, refreshToken: session.refreshToken },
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

    if (!sessionValidForUser(rotated.sessionCreatedAt, user)) {
      await revokeSession(rotated.sessionId, 'account-changed-hands');
      res.status(401);
      throw new Error('Your session has ended. Please log in again.');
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
    }).select('+resetPasswordEmail +googleId');

    if (!user) {
      res.status(400);
      throw new Error('Invalid or expired reset token');
    }

    // The link proves the inbox it was sent to. Only if that is still the account's address does
    // the reset verify the email too (an email change since then clears the token anyway).
    const linkReachedCurrentEmail = Boolean(user.resetPasswordEmail) && user.resetPasswordEmail === user.email;
    const now = new Date();
    const set = { password: await bcrypt.hash(newPassword, User.bcryptRounds()), sessionsValidAfter: now };
    const unset = { resetPasswordToken: 1, resetPasswordExpires: 1, resetPasswordEmail: 1 };
    // A Google link stays only for an address Google is the authority for (Gmail); for any
    // other address the reset, not Google, is what proves the owner now
    if (!googleOwnsAddress({ email: user.email, hd: '' })) unset.googleId = 1;
    if (linkReachedCurrentEmail) {
      set.isVerified = true;
      unset.verificationToken = 1;
      unset.verificationTokenExpires = 1;
      if (!user.isVerified) {
        // The account was never verified: whoever made it may not be this inbox's owner, so what
        // they planted does not carry over to the owner who has just proved the address
        set.addresses = [];
        set.wishlist = [];
        Object.assign(unset, PLANTED_DETAILS_UNSET);
      }
    }
    // One conditional write: nothing applies if the email, the verified state or the token
    // changed since they were read (an email change in another request, a second reset)
    const written = await User.updateOne(
      {
        _id: user._id,
        email: user.email,
        isVerified: user.isVerified,
        resetPasswordToken: hashedToken,
        resetPasswordExpires: { $gt: now },
      },
      { $set: set, $unset: unset }
    );
    if (written.modifiedCount !== 1) {
      res.status(400);
      throw new Error('Invalid or expired reset token');
    }
    clearLoginFailures(user.email);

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

    // Conditional on the token and the address it was sent for: an email change in between
    // (which issues a new token) leaves the account unverified
    const verified = await User.updateOne(
      { _id: user._id, email: user.email, verificationToken: hashedToken, verificationTokenExpires: { $gt: new Date() } },
      { $set: { isVerified: true }, $unset: { verificationToken: 1, verificationTokenExpires: 1 } }
    );
    if (verified.modifiedCount !== 1) {
      res.status(400);
      throw new Error('Invalid or expired verification token');
    }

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
  requestLoginCode,
  googleLogin,
  logout,
  forgotPassword,
  resetPassword,
  verifyEmail,
  resendVerificationEmail,
};
