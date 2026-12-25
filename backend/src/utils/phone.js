/**
 * Phone numbers, checked and stored the same way everywhere (addresses, orders, profile,
 * registration, contact form): as E.164 (+919876543210).
 *
 * The rules come from libphonenumber-js with its "mobile" metadata, so a number is valid only
 * when it is a mobile number of its country: an Indian landline (+91 11 2345 6789) is refused,
 * as delivery partners call or text the buyer. A number without a country code is read as
 * Indian, so the 10-digit numbers saved before E.164 (9876543210) and the ways people type them
 * (098765 43210, 91 98765 43210, 98765-43210) all become +919876543210.
 *
 * The frontend checks with the same library and metadata (frontend/src/lib/phone.ts).
 */
const { parsePhoneNumberFromString } = require('libphonenumber-js/mobile');

const DEFAULT_COUNTRY = 'IN';
/** Digits, spaces, a leading +, brackets, dots and dashes: nothing else is a phone number. */
const PHONE_CHARACTERS = /^\+?[\d\s().-]{6,30}$/;

const PHONE_MESSAGE = 'Please enter a valid mobile number';

/**
 * The number in E.164, or null when it is not a valid mobile number.
 * @param {unknown} value
 * @returns {string | null}
 */
function toE164(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!PHONE_CHARACTERS.test(text)) return null;
  const parsed = parsePhoneNumberFromString(text, DEFAULT_COUNTRY);
  if (!parsed || !parsed.isValid()) return null;
  return parsed.number;
}

module.exports = { toE164, PHONE_MESSAGE, DEFAULT_COUNTRY };
