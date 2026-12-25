/**
 * Password-guessing limits for POST /auth/login, kept deliberately simple:
 *
 *   (a) Per address (rateLimit.middleware.js): at most 10 failed logins per 15 minutes for one
 *       address and email, and 50 failed logins per 15 minutes from one address overall.
 *   (b) Per account (here): failed logins for an email are counted from every address, the same
 *       way whether or not the email has an account, so the count reveals nothing.
 *   (c) Past ACCOUNT_FAILURE_LIMIT (20) failures in 15 minutes (more than one address may make for
 *       one email under (a), so a single attacking address can never cause it), password logins
 *       for that email are paused: every attempt, right or wrong, registered email or not, gets
 *       the same answer at once, before any database lookup, asking the person to reset their
 *       password. An attacker cannot pass that step; the owner can, from their inbox. A successful
 *       reset or Google sign-in works at once and clears the count, as does a successful login
 *       before the pause.
 *
 * There are no queues, pending caps or device tokens to fill, steal or outlive a password change.
 * Memory is bounded: when the table is full, accounts not paused are dropped first (oldest
 * first), so spraying other emails cannot lift a pause. State is per server process (Render runs
 * one), so a restart lifts pauses: the per-address limits still apply.
 */

const WINDOW_MS = 15 * 60 * 1000;
const ACCOUNT_FAILURE_LIMIT = 20;
const MAX_TRACKED_ACCOUNTS = 10000;

const PAUSED_MESSAGE =
  'For your security, password sign-in for this email is paused for 15 minutes after too many failed attempts. ' +
  'Reset your password to sign in now.';

/** @type {Map<string, { failures: number, firstAt: number }>} */
const accounts = new Map();

const accountKey = (email) => (typeof email === 'string' ? email.trim().toLowerCase() : '');

const liveEntry = (key, now = Date.now()) => {
  const entry = accounts.get(key);
  if (entry && now - entry.firstAt > WINDOW_MS) {
    accounts.delete(key);
    return undefined;
  }
  return entry;
};

const isPaused = (key) => (liveEntry(key)?.failures ?? 0) >= ACCOUNT_FAILURE_LIMIT;

/** Makes room for one entry: drops the oldest entry that is not paused (or the oldest at all). */
const makeRoom = () => {
  const now = Date.now();
  let oldest = null;
  for (const [key, entry] of accounts) {
    if (now - entry.firstAt > WINDOW_MS || entry.failures < ACCOUNT_FAILURE_LIMIT) {
      accounts.delete(key);
      return;
    }
    if (oldest === null) oldest = key;
  }
  if (oldest !== null) accounts.delete(oldest);
};

const recordFailure = (key) => {
  const entry = liveEntry(key);
  if (entry) {
    entry.failures += 1;
    return;
  }
  if (accounts.size >= MAX_TRACKED_ACCOUNTS) makeRoom();
  accounts.set(key, { failures: 1, firstAt: Date.now() });
};

/** Clears an email's count: after a successful login, password reset or Google sign-in. */
const clearLoginFailures = (email) => {
  accounts.delete(accountKey(email));
};

/**
 * Express middleware for POST /auth/login, after the body is validated: refuses a paused email
 * at once, and counts the attempt's outcome when the response ends (401 counts as a failure).
 */
const throttleLogin = (req, res, next) => {
  const key = accountKey(req.body?.email);
  if (!key) return next();
  if (isPaused(key)) {
    return res.status(429).json({ success: false, code: 'LOGIN_PAUSED', message: PAUSED_MESSAGE });
  }
  res.once('finish', () => {
    if (res.statusCode === 401) recordFailure(key);
    else if (res.statusCode === 200) clearLoginFailures(key);
  });
  return next();
};

/** Forgets everything. Tests call it between cases. */
const resetLoginThrottle = () => accounts.clear();

module.exports = {
  ACCOUNT_FAILURE_LIMIT,
  PAUSED_MESSAGE,
  throttleLogin,
  clearLoginFailures,
  resetLoginThrottle,
};
