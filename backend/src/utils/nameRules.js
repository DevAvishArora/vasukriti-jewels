/**
 * Rules for person names that end up in emails and the admin panel.
 * A name may not carry markup or a link: emails show it as text, and a link in a
 * "Hi <name>" line would let anyone send phishing from the shop's address.
 */

const URL_PATTERN =
  /(https?:\/\/|www\.|[a-z0-9-]+\.(com|net|org|in|io|co|xyz|info|biz|store|online|site|shop|app|ru|cn|top|link|me|ly|gl|to|click|live)(\/|\b))/i;

/**
 * Why a name is refused, or null when it is acceptable.
 * @param {unknown} value
 * @returns {string|null}
 */
const nameProblem = (value) => {
  if (typeof value !== 'string') return 'Full name must be text';
  if (/[<>]/.test(value)) return 'Full name cannot contain < or >';
  if (URL_PATTERN.test(value)) return 'Full name cannot contain a link';
  return null;
};

/** express-validator custom check built on nameProblem. */
const assertSafeName = (value) => {
  const problem = nameProblem(value);
  if (problem) throw new Error(problem);
  return true;
};

module.exports = { nameProblem, assertSafeName };
