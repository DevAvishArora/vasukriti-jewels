/**
 * Private links to guest orders.
 *
 * A guest has no account, so the only way back to their order is a link carrying a secret:
 *   <FRONTEND_URL>/order-status#<order id>.<token>
 * The token is 32 bytes from crypto.randomBytes (256 bits, base64url: 43 characters). Only its
 * SHA-256 is stored, on the order (Order.guestAccess, select: false), so a database leak gives no
 * usable links. The token sits after '#': browsers never send the fragment to a server, so it
 * never reaches the web host's or the API's access logs, nor a Referer header. The page reads it
 * and POSTs { orderId, token } in a JSON body.
 *
 * Every guest endpoint needs both the order id and the token; neither alone opens anything. The
 * token is compared with each stored hash in constant time (crypto.timingSafeEqual over the
 * digests), every stored hash is compared (no early exit), and an unknown order, a wrong token
 * and an expired one all answer the same.
 *
 * Expiry: each link works for 180 days from when it was issued, twice the longest delivery and
 * support period the shop expects (orders arrive within days; 90 days was the floor asked for).
 * "Find my order" or an admin can issue a new link at any time; issuing one keeps the earlier
 * ones (the newest MAX_LINKS_PER_ORDER), so a stranger asking for a link never breaks the one in
 * the customer's inbox, and the new link only ever goes to the order's own email.
 *
 * Tokens are never logged: no log line includes one, and they never travel in a URL the server
 * sees (utils/redact.js also strips ?token= and ?accessToken= from logged URLs, should one appear).
 */
const crypto = require('crypto');
const mongoose = require('mongoose');

const TOKEN_BYTES = 32;
const LINK_TTL_DAYS = 180;
const MAX_LINKS_PER_ORDER = 5;
/** base64url of 32 bytes: 43 characters from [A-Za-z0-9_-] */
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest();

/**
 * A new private link token and what to store for it.
 * @param {Date} [now]
 * @returns {{ token: string, entry: { hash: string, createdAt: Date, expiresAt: Date } }}
 */
const issueGuestToken = (now = new Date()) => {
  const token = crypto.randomBytes(TOKEN_BYTES).toString('base64url');
  return {
    token,
    entry: {
      hash: sha256(token).toString('hex'),
      createdAt: now,
      expiresAt: new Date(now.getTime() + LINK_TTL_DAYS * 24 * 60 * 60 * 1000),
    },
  };
};

/**
 * True when `token` matches one of the order's unexpired link hashes, compared in constant time.
 * @param {{ guestAccess?: Array<{ hash: string, expiresAt: Date }> }} order loaded with +guestAccess
 * @param {unknown} token
 */
const tokenOpensOrder = (order, token, now = new Date()) => {
  if (typeof token !== 'string' || !TOKEN_FORMAT.test(token)) return false;
  const presented = sha256(token);
  let matched = false;
  for (const entry of order?.guestAccess ?? []) {
    const stored = Buffer.from(String(entry.hash), 'hex');
    const equal = stored.length === presented.length && crypto.timingSafeEqual(stored, presented);
    // Every entry is compared, whatever the outcome, and expiry is checked after the comparison
    if (equal && entry.expiresAt > now) matched = true;
  }
  return matched;
};

/**
 * The guest order a private link opens, or null: a bad id, an unknown order, an order that is
 * not a guest order, a wrong or expired token all give null, so the caller answers them alike.
 * @param {unknown} orderId
 * @param {unknown} token
 * @param {string} [select] extra fields to load (space-separated, as mongoose select)
 */
const findOrderByGuestLink = async (orderId, token, select = '') => {
  if (typeof orderId !== 'string' || !mongoose.isValidObjectId(orderId)) return null;
  if (typeof token !== 'string' || !TOKEN_FORMAT.test(token)) return null;
  const Order = require('../models/Order');
  const order = await Order.findById(orderId).select(`+guestAccess ${select}`.trim());
  if (!order || !order.guest?.email) return null;
  return tokenOpensOrder(order, token) ? order : null;
};

/**
 * Adds a new link to a guest order, keeping the newest MAX_LINKS_PER_ORDER (expired ones go first).
 * @returns {Promise<string|null>} the new token, or null when the order is not a guest order
 */
const addGuestLink = async (orderId, now = new Date()) => {
  const Order = require('../models/Order');
  const { token, entry } = issueGuestToken(now);
  const updated = await Order.updateOne(
    { _id: orderId, 'guest.email': { $exists: true } },
    [
      {
        $set: {
          guestAccess: {
            $slice: [
              {
                $concatArrays: [
                  { $filter: { input: { $ifNull: ['$guestAccess', []] }, cond: { $gt: ['$$this.expiresAt', now] } } },
                  [{ $literal: entry }],
                ],
              },
              -MAX_LINKS_PER_ORDER,
            ],
          },
        },
      },
    ],
    { updatePipeline: true }
  );
  return updated.modifiedCount === 1 ? token : null;
};

/** The private link for a token, on the shop's site (FRONTEND_URL), for emails. */
const guestOrderLink = (orderId, token) => `${process.env.FRONTEND_URL || ''}/order-status#${orderId}.${token}`;

module.exports = {
  LINK_TTL_DAYS,
  MAX_LINKS_PER_ORDER,
  TOKEN_FORMAT,
  issueGuestToken,
  tokenOpensOrder,
  findOrderByGuestLink,
  addGuestLink,
  guestOrderLink,
};
