/**
 * Bounds password guessing against one account from many addresses, without locking out its owner.
 *
 * The per-IP limits (rateLimit.middleware.js) stop one address quickly. Across addresses:
 *   - each login attempt for an account is counted when it arrives (before the password check)
 *     and the count is cleared only by a successful login or a password reset;
 *   - attempts for one account run one at a time, each after the previous one finished, and past
 *     FREE_ATTEMPTS each waits longer (doubling from 250 ms, capped at LOGIN_THROTTLE_MAX_MS,
 *     default 10 s), so the guess rate per account is bounded however many addresses are used;
 *   - at most MAX_PENDING attempts may wait for one account; more are refused with 429.
 * The owner is not held up by this: a login from a recognised device (the device token a
 * successful login returns, sent back with the next login) or from an address that signed in to
 * the account successfully in the last 30 days skips the queue (the per-IP limits still apply).
 *
 * Memory is bounded: attempts for emails with no account are forgotten once checked, and when the
 * table is full the oldest entries that are neither busy nor under attack are dropped first.
 * State is per server process (Render runs one).
 */
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { ipKeyGenerator } = require('express-rate-limit');

const WINDOW_MS = 15 * 60 * 1000;
const FREE_ATTEMPTS = 5;
const BASE_DELAY_MS = 250;
const DEFAULT_MAX_DELAY_MS = 10 * 1000;
const MAX_PENDING = 5;
const MAX_TRACKED_ACCOUNTS = 10000;
const TRUSTED_IP_DAYS = 30;
const MAX_TRUSTED_IPS_PER_ACCOUNT = 5;
const DEVICE_TOKEN_DAYS = 90;

/** @type {Map<string, { attempts: number, firstAt: number, pending: number, tail: Promise<void> }>} */
const accounts = new Map();
/** @type {Map<string, Map<string, number>>} account -> address -> last successful login (ms) */
const trustedIps = new Map();

const accountKey = (email) => (typeof email === 'string' ? email.trim().toLowerCase() : '');
const ipKey = (req) => ipKeyGenerator(req.ip || '');

const maxDelayMs = () => {
  const configured = Number.parseInt(process.env.LOGIN_THROTTLE_MAX_MS, 10);
  return Number.isInteger(configured) && configured >= 0 ? configured : DEFAULT_MAX_DELAY_MS;
};

const delayFor = (attempts) =>
  attempts < FREE_ATTEMPTS ? 0 : Math.min(BASE_DELAY_MS * 2 ** (attempts - FREE_ATTEMPTS), maxDelayMs());

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Drops one entry to make room: the oldest that is idle and not under attack, else the oldest idle. */
const evictOne = () => {
  let fallback = null;
  for (const [key, entry] of accounts) {
    if (entry.pending > 0) continue;
    if (entry.attempts <= FREE_ATTEMPTS) {
      accounts.delete(key);
      return;
    }
    if (!fallback) fallback = key;
  }
  if (fallback) accounts.delete(fallback);
};

const entryFor = (key, now = Date.now()) => {
  let entry = accounts.get(key);
  if (entry && entry.pending === 0 && now - entry.firstAt > WINDOW_MS) {
    accounts.delete(key);
    entry = undefined;
  }
  if (!entry) {
    if (accounts.size >= MAX_TRACKED_ACCOUNTS) evictOne();
    entry = { attempts: 0, firstAt: now, pending: 0, tail: Promise.resolve() };
    accounts.set(key, entry);
  }
  return entry;
};

const deviceSecret = () =>
  crypto.createHmac('sha256', String(process.env.JWT_SECRET)).update('login-device-v1').digest();

/** A token for this device and account, returned by a successful login and sent with the next. */
const issueDeviceToken = (email) =>
  jwt.sign({ typ: 'device', acc: accountKey(email), did: crypto.randomBytes(8).toString('hex') }, deviceSecret(), {
    algorithm: 'HS256',
    expiresIn: `${DEVICE_TOKEN_DAYS}d`,
  });

const isRecognisedDevice = (token, key) => {
  if (typeof token !== 'string' || !token) return false;
  try {
    const payload = jwt.verify(token, deviceSecret(), { algorithms: ['HS256'] });
    return payload.typ === 'device' && payload.acc === key;
  } catch {
    return false;
  }
};

const isTrustedIp = (key, ip, now = Date.now()) => {
  const seen = trustedIps.get(key)?.get(ip);
  return seen !== undefined && now - seen < TRUSTED_IP_DAYS * 86400000;
};

/** True when this login may skip the per-account queue: a recognised device or address. */
const isRecognised = (req, key) => isRecognisedDevice(req.body?.deviceToken, key) || isTrustedIp(key, ipKey(req));

/**
 * Express middleware for POST /auth/login, after the body is validated. Counts the attempt,
 * waits its turn, and frees the turn when the response ends.
 */
const throttleLogin = async (req, res, next) => {
  const key = accountKey(req.body?.email);
  if (!key || isRecognised(req, key)) return next();

  const entry = entryFor(key);
  if (entry.pending >= MAX_PENDING) {
    entry.attempts += 1;
    return res.status(429).json({
      success: false,
      message: 'Too many login attempts for this account right now. Please wait a minute, or reset your password.',
    });
  }

  entry.pending += 1;
  const previous = entry.tail;
  let finish;
  entry.tail = new Promise((resolve) => {
    finish = resolve;
  });
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    entry.pending -= 1;
    finish();
  };
  res.once('finish', release);
  res.once('close', release);

  try {
    await previous;
    // Reserved now, before the password is checked; cleared only by a success or a reset
    const delay = delayFor(entry.attempts);
    entry.attempts += 1;
    if (delay > 0) await sleep(delay);
    return next();
  } catch (error) {
    release();
    return next(error);
  }
};

/** The email had no account: its attempt is not kept (only real accounts are tracked). */
const forgetUnknownAccount = (email) => {
  const key = accountKey(email);
  const entry = accounts.get(key);
  if (!entry) return;
  entry.attempts = Math.max(0, entry.attempts - 1);
  if (entry.attempts === 0 && entry.pending <= 1) accounts.delete(key);
};

/** A successful login: the count is cleared, and this address is recognised for the account. */
const recordLoginSuccess = (email, req) => {
  const key = accountKey(email);
  const entry = accounts.get(key);
  if (entry) {
    entry.attempts = 0;
    entry.firstAt = Date.now();
  }
  if (!req) return;
  let ips = trustedIps.get(key);
  if (!ips) {
    if (trustedIps.size >= MAX_TRACKED_ACCOUNTS) trustedIps.delete(trustedIps.keys().next().value);
    ips = new Map();
    trustedIps.set(key, ips);
  }
  ips.delete(ipKey(req));
  ips.set(ipKey(req), Date.now());
  while (ips.size > MAX_TRUSTED_IPS_PER_ACCOUNT) ips.delete(ips.keys().next().value);
};

/** A password reset: the account's count is cleared. */
const clearLoginAttempts = (email) => {
  const entry = accounts.get(accountKey(email));
  if (entry) entry.attempts = 0;
};

/** How long the next queued login for this account would wait (for tests and diagnostics). */
const loginDelayMs = (email) => delayFor(accounts.get(accountKey(email))?.attempts || 0);

/** Forgets everything. Tests call it between cases. */
const resetLoginThrottle = () => {
  accounts.clear();
  trustedIps.clear();
};

module.exports = {
  FREE_ATTEMPTS,
  MAX_PENDING,
  throttleLogin,
  issueDeviceToken,
  forgetUnknownAccount,
  recordLoginSuccess,
  clearLoginAttempts,
  loginDelayMs,
  resetLoginThrottle,
};
