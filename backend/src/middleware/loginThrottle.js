/**
 * Password-guessing limits for POST /auth/login:
 *
 *   (a) Per address (rateLimit.middleware.js): at most 10 failed logins per 15 minutes for one
 *       address and email, and 50 failed logins per 15 minutes from one address overall.
 *   (b) Per email (here), registered or not and counted the same way, so the count reveals
 *       nothing: failed logins from every address, plus attempts still in flight. Each attempt is
 *       reserved synchronously when it arrives, so parallel requests cannot all slip past the
 *       limit; the reservation becomes a failure on a 401 and is released otherwise.
 *   (c) Once failures + attempts in flight reach ACCOUNT_FAILURE_LIMIT (20, more than one
 *       address may make for one email under (a)), password sign-in for that email is paused for
 *       the rest of the 15 minutes. Every attempt then gets the same answer at once, before any
 *       lookup, unless it carries a one-time code: the owner asks for one (POST
 *       /auth/login-code), we email it, and the correct password together with the code signs
 *       them in (authController). An attacker without the inbox cannot pass; each code expires in
 *       10 minutes and allows 5 tries with the right password. The submitted code is checked
 *       first: wrong codes (at most PAUSED_CODE_ATTEMPT_LIMIT, 10, per email during the pause, then
 *       the pause answer) never spend the right code's tries, so junk cannot lock the owner out. A successful login, password reset or
 *       Google sign-in clears the counts.
 *
 * No queues, no device tokens. Memory is bounded: when the table is full, entries that are idle
 * and not paused are dropped first (oldest first), so spraying other emails cannot lift a pause.
 * State is per server process (Render runs one); a restart lifts pauses, the per-address limits
 * still apply.
 */

const WINDOW_MS = 15 * 60 * 1000;
const ACCOUNT_FAILURE_LIMIT = 20;
/** Wrong codes accepted per email during a pause; past this a wrong code gets the pause answer. */
const PAUSED_CODE_ATTEMPT_LIMIT = 10;
const MAX_TRACKED_ACCOUNTS = 10000;

const PAUSED_MESSAGE =
  'For your security, password sign-in for this email is paused after too many failed attempts. ' +
  'We can email you a one-time code to sign in now, or you can reset your password.';

/** @type {Map<string, { failures: number, inflight: number, codeAttempts: number, firstAt: number }>} */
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
    entry.codeAttempts = 0;
    entry.firstAt = now;
  }
  if (!entry) {
    if (accounts.size >= MAX_TRACKED_ACCOUNTS) makeRoom();
    entry = { failures: 0, inflight: 0, codeAttempts: 0, firstAt: now };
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
  entry.codeAttempts = 0;
  entry.firstAt = Date.now();
  if (entry.inflight === 0) accounts.delete(key);
};

const hasCode = (body) => typeof body?.code === 'string' && body.code.trim() !== '';

/**
 * Express middleware for POST /auth/login, after the body is validated. Reserves the attempt,
 * or, while the email is paused, lets through only attempts that carry a one-time code (marked
 * req.loginCodeRequired for the controller).
 */
const throttleLogin = (req, res, next) => {
  const key = accountKey(req.body?.email);
  if (!key) return next();
  const entry = entryFor(key);

  if (entry.failures + entry.inflight >= ACCOUNT_FAILURE_LIMIT) {
    if (!hasCode(req.body)) {
      return res.status(429).json({ success: false, code: 'LOGIN_PAUSED', message: PAUSED_MESSAGE });
    }
    // The emailed code is what guards these: the controller checks it first, and wrong codes are
    // capped (registerWrongLoginCode) without touching the right code's tries
    req.loginCodeRequired = true;
    return next();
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

/**
 * Counts a wrong code submitted during a pause.
 * @returns {boolean} true when the email is past PAUSED_CODE_ATTEMPT_LIMIT wrong codes
 */
const registerWrongLoginCode = (email) => {
  const entry = entryFor(accountKey(email));
  entry.codeAttempts += 1;
  return entry.codeAttempts > PAUSED_CODE_ATTEMPT_LIMIT;
};

/** Forgets everything. Tests call it between cases. */
const resetLoginThrottle = () => accounts.clear();

module.exports = {
  ACCOUNT_FAILURE_LIMIT,
  PAUSED_CODE_ATTEMPT_LIMIT,
  PAUSED_MESSAGE,
  throttleLogin,
  registerWrongLoginCode,
  clearLoginFailures,
  resetLoginThrottle,
};
