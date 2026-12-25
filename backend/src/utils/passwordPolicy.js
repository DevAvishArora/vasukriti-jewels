/**
 * The password rules for every place a password is chosen: signup, reset, change, and an admin
 * creating a staff account.
 *
 * Following NIST SP 800-63B: a minimum length, a maximum generous enough for passphrases, and a
 * check against passwords attackers try first. No composition rules (one capital, one symbol...):
 * they make passwords harder to remember without making them harder to guess.
 */

const MIN_LENGTH = 8;
const MAX_LENGTH = 128;

/**
 * Passwords that appear at the top of every leaked-password list, plus the shop's own name.
 * A password is refused when it, or it with trailing digits and symbols removed
 * ("Password123!" -> "password"), is in this set.
 */
const COMMON = new Set([
  '123456', '1234567', '12345678', '123456789', '1234567890', '12345678910', '0987654321', '987654321',
  '11111111', '111111111', '00000000', '000000000', '88888888', '66666666', '12341234', '11223344',
  '123123123', '123321123', '147258369', '159753', '159357', '1qaz2wsx', '1q2w3e4r', '1q2w3e4r5t',
  'q1w2e3r4', 'q1w2e3r4t5', 'zaq12wsx', 'zaq1zaq1', 'qazwsx', 'qazwsxedc', 'qweasdzxc', 'asdfghjkl',
  'asdfgh', 'zxcvbnm', 'qwerty', 'qwertyui', 'qwertyuiop', 'qwerty123', 'azerty', 'abcd1234',
  'abc12345', 'abcdefgh', 'abcdefg', 'abcdef', 'aaaaaaaa', 'password', 'passw0rd', 'p@ssword',
  'p@ssw0rd', 'pa55word', 'pass1234', 'passpass', 'password1', 'password12', 'password123',
  'mypassword', 'newpassword', 'secret', 'secret123', 'letmein', 'welcome', 'welcome1', 'login',
  'admin', 'administrator', 'admin123', 'root', 'master', 'iloveyou', 'iloveu', 'loveyou', 'lovely',
  'sunshine', 'princess', 'football', 'baseball', 'cricket', 'dragon', 'monkey', 'shadow', 'superman',
  'batman', 'starwars', 'pokemon', 'michael', 'jennifer', 'jordan', 'hunter', 'charlie', 'freedom',
  'whatever', 'trustno1', 'computer', 'internet', 'samsung', 'google', 'facebook', 'instagram',
  'killer', 'cheese', 'chocolate', 'flower', 'butterfly', 'summer', 'winter', 'snoopy', 'liverpool',
  'chelsea', 'arsenal', 'india', 'bharat', 'hindustan', 'mumbai', 'delhi', 'krishna', 'ganesh',
  'jaishriram', 'omsairam', 'saibaba', 'jaihind', 'changeme', 'default', 'guest', 'test', 'testing',
  'test1234', 'temp', 'temp1234', 'qwer1234', 'asdf1234', 'zxcv1234', 'jewellery', 'jewelry', 'jewels',
  'vasukriti', 'vasukritijewels',
]);

/** Lower-cases and strips trailing digits and symbols: "Password123!" becomes "password". */
const baseWord = (password) => password.toLowerCase().replace(/[^a-z]+$/, '');

/**
 * Why a password is not allowed, or null when it is.
 * @param {unknown} password
 * @param {{ email?: string, fullName?: string }} [context] the account's own details, which a
 *   password must not simply repeat
 * @returns {string|null}
 */
const passwordProblem = (password, { email, fullName } = {}) => {
  if (typeof password !== 'string' || password.length === 0) return 'Password is required';
  if (password.length < MIN_LENGTH) return `Password must be at least ${MIN_LENGTH} characters`;
  if (password.length > MAX_LENGTH) return `Password must be at most ${MAX_LENGTH} characters`;

  const lower = password.toLowerCase();
  if (COMMON.has(lower) || COMMON.has(baseWord(password)) || /^(.)\1+$/.test(password)) {
    return 'This password is too common. Choose a longer or less predictable one.';
  }

  const emailText = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const localPart = emailText.split('@')[0];
  if (emailText && (lower === emailText || (localPart.length >= 4 && baseWord(password) === localPart))) {
    return 'Your password must not be your email address';
  }
  const nameText = typeof fullName === 'string' ? fullName.trim().toLowerCase().replace(/\s+/g, '') : '';
  if (nameText.length >= 4 && baseWord(password).replace(/\s+/g, '') === nameText) {
    return 'Your password must not be your name';
  }
  return null;
};

/**
 * express-validator custom check: passes the request's email and full name as context, from the
 * body or, for a signed-in user, from their account.
 */
const assertAcceptablePassword = (value, { req }) => {
  const problem = passwordProblem(value, {
    email: req.body?.email ?? req.user?.email,
    fullName: req.body?.fullName ?? req.user?.fullName,
  });
  if (problem) throw new Error(problem);
  return true;
};

module.exports = { MIN_LENGTH, MAX_LENGTH, passwordProblem, assertAcceptablePassword };
