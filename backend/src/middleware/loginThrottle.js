/**
 * Password-guessing limits for POST /auth/login:
 *
 *   (a) Per address (rateLimit.middleware.js): at most 10 failed logins per 15 minutes for one
 *       address and email, and 50 failed logins per 15 minutes from one address overall.
 *   (b) Per email (here), registered or not and counted the same way: failed logins from every
 *       address, plus attempts still in flight. Each attempt is reserved synchronously when it
 *       arrives, so parallel requests cannot exceed the limit; the reservation becomes a failure
 *       on a 401 and is released otherwise.
 *   (c) Once failures + attempts in flight reach ACCOUNT_FAILURE_LIMIT (20, more than one
 *       address may make for one email under (a)), password sign-in for that email is paused for
 *       the rest of the 15 minutes. Every attempt then gets the same 429, right password or
 *       wrong, registered email or not, before any lookup or password comparison.
 *
 * The trade-off, accepted on purpose: anyone who knows an email can pause its password sign-in
 * for 15 minutes from 2 or more addresses. The owner is never shut out of the account: "Forgot
 * password" (a single-use, one-hour, high-entropy emailed link) always works, and a successful
 * reset clears the pause, as does Google sign-in for a Google account. Simpler escapes (emailed
 * codes, trusted devices) were tried and each opened new guessing or timing holes.
 *
 * Memory is bounded: when the table is full, entries that are idle and not paused are dropped
 * first (oldest first), so spraying other emails cannot lift a pause. State is per server process
 * (Render runs one); a restart lifts pauses, the per-address limits still apply.
 */

const WINDOW_MS = 15 * 60 * 1000;
const ACCOUNT_FAILURE_LIMIT = 20;
const MAX_TRACKED_ACCOUNTS = 10000;

const PAUSED_MESSAGE = 'Too many attempts. Wait 15 minutes or reset your password.';

/** @type {Map<string, { failures: number, inflight: number, firstAt: number }>} */
const accounts = new Map();

const accountKey = (email) => (typeof email === 'string' ? email.trim().toLowerCase() : '');

const isIdleAndUnpaused = (entry, now) =>
  entry.inflight === 0 && (now - entry.firstAt > WINDOW_MS || entry.failures < ACCOUNT_FAILURE_LIMIT);

/** Makes room for one entry: drops the oldest idle, unpaused entry, else the oldest idle one. */
const makeRoom = () => {
  const now = Date.now();
  let oldestIdle = null;
  for (const [key, entry] of accounts) {
    if (isIdleAndUnpaused(entry, now)) {
      accounts.delete(key);
      return;
    }
    if (oldestIdle === null && entry.inflight === 0) oldestIdle = key;
  }
  if (oldestIdle !== null) accounts.delete(oldestIdle);
};

const entryFor = (key) => {
  const now = Date.now();
  let entry = accounts.get(key);
  if (entry && now - entry.firstAt > WINDOW_MS) {
    // The window is over: failures are forgotten, attempts in flight still count
    entry.failures = 0;
    entry.firstAt = now;
  }
  if (!entry) {
    if (accounts.size >= MAX_TRACKED_ACCOUNTS) makeRoom();
    entry = { failures: 0, inflight: 0, firstAt: now };
    accounts.set(key, entry);
  }
  return entry;
};

/** Clears an email's failures: after a successful login, password reset or Google sign-in. */
const clearLoginFailures = (email) => {
  const key = accountKey(email);
  const entry = accounts.get(key);
  if (!entry) return;
  entry.failures = 0;
  entry.firstAt = Date.now();
  if (entry.inflight === 0) accounts.delete(key);
};

/**
 * Express middleware for POST /auth/login, after the body is validated: answers a paused email
 * at once, otherwise reserves the attempt and settles it when the response ends.
 */
const throttleLogin = (req, res, next) => {
  const key = accountKey(req.body?.email);
  if (!key) return next();
  const entry = entryFor(key);

  if (entry.failures + entry.inflight >= ACCOUNT_FAILURE_LIMIT) {
    return res.status(429).json({ success: false, code: 'LOGIN_PAUSED', message: PAUSED_MESSAGE });
  }

  entry.inflight += 1;
  let settled = false;
  const settle = (status) => {
    if (settled) return;
    settled = true;
    entry.inflight -= 1;
    if (status === 401) entry.failures += 1;
    else if (status === 200) clearLoginFailures(key);
  };
  res.once('finish', () => settle(res.statusCode));
  res.once('close', () => settle(res.writableFinished ? res.statusCode : 0));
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
