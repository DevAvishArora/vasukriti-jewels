/**
 * Slows password guessing against one account from many addresses, without letting anyone lock
 * the account's owner out.
 *
 * The per-IP limits (rateLimit.middleware.js) stop one address quickly. Across addresses, each
 * failed login for an account adds to that account's count; past FREE_FAILURES every login for it,
 * right or wrong, waits a little longer (doubling, capped at LOGIN_THROTTLE_MAX_MS, default 10 s).
 * The owner's correct password still signs them in, only more slowly, and a successful login or a
 * password reset clears the count. Counts are kept in memory for 15 minutes (one server process).
 */

const WINDOW_MS = 15 * 60 * 1000;
const FREE_FAILURES = 5;
const BASE_DELAY_MS = 250;
const DEFAULT_MAX_DELAY_MS = 10 * 1000;
const MAX_TRACKED_ACCOUNTS = 10000;

/** @type {Map<string, { failures: number, firstAt: number }>} */
const failuresByAccount = new Map();

const accountKey = (email) => (typeof email === 'string' ? email.trim().toLowerCase() : '');

const maxDelayMs = () => {
  const configured = Number.parseInt(process.env.LOGIN_THROTTLE_MAX_MS, 10);
  return Number.isInteger(configured) && configured >= 0 ? configured : DEFAULT_MAX_DELAY_MS;
};

const currentEntry = (key, now = Date.now()) => {
  const entry = failuresByAccount.get(key);
  if (!entry) return null;
  if (now - entry.firstAt > WINDOW_MS) {
    failuresByAccount.delete(key);
    return null;
  }
  return entry;
};

/** How long a login for this account waits now. */
const loginDelayMs = (email) => {
  const entry = currentEntry(accountKey(email));
  if (!entry || entry.failures <= FREE_FAILURES) return 0;
  return Math.min(BASE_DELAY_MS * 2 ** (entry.failures - FREE_FAILURES - 1), maxDelayMs());
};

/** Counts one failed password login for the account. */
const recordLoginFailure = (email) => {
  const key = accountKey(email);
  if (!key) return;
  const entry = currentEntry(key);
  if (entry) {
    entry.failures += 1;
    return;
  }
  if (failuresByAccount.size >= MAX_TRACKED_ACCOUNTS) {
    // Drop the oldest account (Map keeps insertion order) so memory stays bounded
    failuresByAccount.delete(failuresByAccount.keys().next().value);
  }
  failuresByAccount.set(key, { failures: 1, firstAt: Date.now() });
};

/** Forgets the account's failures: after its owner signs in or resets the password. */
const clearLoginFailures = (email) => {
  failuresByAccount.delete(accountKey(email));
};

/** Express middleware for POST /auth/login, after the body is validated. */
const throttleLogin = (req, res, next) => {
  const delay = loginDelayMs(req.body?.email);
  if (delay === 0) return next();
  setTimeout(next, delay);
};

module.exports = {
  FREE_FAILURES,
  throttleLogin,
  loginDelayMs,
  recordLoginFailure,
  clearLoginFailures,
};
