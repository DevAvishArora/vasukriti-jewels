/**
 * express-validator chains for the fields every customer form shares: phone and Indian PIN code.
 * Factories, because a chain is mutable and each route needs its own.
 */
const { body } = require('express-validator');
const { toE164, PHONE_MESSAGE } = require('../utils/phone');

/** A six-digit Indian PIN code; the first digit is never 0. */
const PINCODE = /^[1-9]\d{5}$/;
const PINCODE_MESSAGE = 'Please provide a valid 6-digit pincode';

/**
 * A mobile number, stored as E.164. Required unless `optional`; an optional one may be empty
 * (an empty value clears it, for the profile).
 * @param {string} field the body path, e.g. 'phone' or 'shippingAddress.phone'
 * @param {{ optional?: boolean }} [options]
 */
const phoneField = (field, { optional = false } = {}) => {
  const start = body(field);
  const chain = optional
    ? start.optional({ values: 'falsy' })
    : start.exists({ values: 'falsy' }).withMessage('Phone is required').bail();
  return chain
    .custom((value) => {
      if (toE164(value) === null) throw new Error(PHONE_MESSAGE);
      return true;
    })
    .customSanitizer((value) => toE164(value));
};

/** A required Indian PIN code, trimmed. */
const pincodeField = (field) =>
  body(field)
    .isString()
    .withMessage('Pincode is required')
    .bail()
    .trim()
    .notEmpty()
    .withMessage('Pincode is required')
    .bail()
    .matches(PINCODE)
    .withMessage(PINCODE_MESSAGE);

module.exports = { phoneField, pincodeField, PINCODE, PINCODE_MESSAGE };
