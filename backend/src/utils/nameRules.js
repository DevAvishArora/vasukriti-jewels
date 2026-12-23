/**
 * Rules for person names that end up in emails and the admin panel.
 * A name may not carry markup or a link: emails show it as text, and a link in a
 * "Hi <name>" line would let anyone send phishing from the shop's address.
 *
 * An allowlist, not a denylist of web addresses: letters and combining marks in
 * any script (so Devanagari and accented names work), separated by single spaces,
 * apostrophes or hyphens, plus initials written "A. Kumar" or "A.K. Sharma".
 * A period may only sit between single-letter initials or before a space, so "evil.com",
 * "x.com" or "t.co" can never pass, and digits, "/", ":" and "@" are never allowed.
 */

const NAME_SHAPE = /^[\p{L}\p{M}]+(?:(?:\. ?|[ '’-])[\p{L}\p{M}]+)*\.?$/u;
// A period after a segment of two or more letters (e.g. "evil.com", "Mr.Smith.in").
const PERIOD_AFTER_WORD = /[\p{L}\p{M}]{2,}\./u;
// A period directly followed by two or more letters (e.g. "x.com", "t.co"): an unspaced
// period may only join single-letter initials, so "J.Smith" must be written "J. Smith".
const PERIOD_BEFORE_WORD = /\.[\p{L}\p{M}]{2,}/u;
const MIN_LENGTH = 2;
const MAX_LENGTH = 60;

/**
 * Why a name is refused, or null when it is acceptable.
 * @param {unknown} value
 * @returns {string|null}
 */
const nameProblem = (value) => {
  if (typeof value !== 'string') return 'Full name must be text';
  const name = value.trim();
  if (name.length < MIN_LENGTH || name.length > MAX_LENGTH) {
    return `Full name must be ${MIN_LENGTH} to ${MAX_LENGTH} characters`;
  }
  if (!NAME_SHAPE.test(name) || PERIOD_AFTER_WORD.test(name) || PERIOD_BEFORE_WORD.test(name)) {
    return 'Full name can only contain letters, spaces, apostrophes, hyphens and initials';
  }
  return null;
};

/** express-validator custom check built on nameProblem. */
const assertSafeName = (value) => {
  const problem = nameProblem(value);
  if (problem) throw new Error(problem);
  return true;
};

module.exports = { nameProblem, assertSafeName };
