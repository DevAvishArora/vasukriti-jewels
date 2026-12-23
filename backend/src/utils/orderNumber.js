const crypto = require('crypto');

/**
 * Builds an order number: VJ + yymm (UTC) + the time in base 36 + 5 random base-36 characters,
 * for example VJ2612MJ8Q2K3XA7F0P. Two orders collide only if they share the same millisecond
 * and the same 5 random characters (1 in 60 million); callers still retry on a duplicate key.
 */
const generateOrderNumber = (date = new Date()) => {
  const year = String(date.getUTCFullYear()).slice(-2);
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const time = date.getTime().toString(36).toUpperCase();
  const random = crypto.randomBytes(4).readUInt32BE(0).toString(36).toUpperCase().padStart(5, '0').slice(-5);
  return `VJ${year}${month}${time}${random}`;
};

module.exports = { generateOrderNumber };
