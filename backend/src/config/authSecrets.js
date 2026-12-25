/**
 * Boot-time checks of the token signing secrets. Anyone who knows or guesses JWT_SECRET can sign
 * an access token for any account, the admin's included, so a missing, short, reused or sample
 * secret stops a production or staging server from starting. Development only warns.
 */

const MIN_SECRET_LENGTH = 32;

/** Values copied from guides and samples, which an attacker would try first. */
const KNOWN_SAMPLES = [/change.?me/i, /your.?(jwt|refresh)?.?secret/i, /^secret$/i, /^(jwt|refresh).?secret$/i, /example/i, /placeholder/i];

/**
 * What is wrong with the secrets, as a list of plain sentences (empty when nothing is).
 * @param {NodeJS.ProcessEnv} env
 * @returns {string[]}
 */
const authSecretProblems = (env = process.env) => {
  const problems = [];
  for (const name of ['JWT_SECRET', 'JWT_REFRESH_SECRET']) {
    const value = env[name];
    if (!value) {
      problems.push(`${name} is not set`);
      continue;
    }
    if (value.length < MIN_SECRET_LENGTH) {
      problems.push(`${name} is shorter than ${MIN_SECRET_LENGTH} characters`);
    }
    if (KNOWN_SAMPLES.some((pattern) => pattern.test(value))) {
      problems.push(`${name} looks like a sample value`);
    }
  }
  if (env.JWT_SECRET && env.JWT_SECRET === env.JWT_REFRESH_SECRET) {
    problems.push('JWT_SECRET and JWT_REFRESH_SECRET must be different');
  }
  return problems;
};

/**
 * Logs the problems; in production and staging, throws so the server does not start.
 * @param {{ error: Function, warn: Function }} logger
 */
const assertAuthSecrets = (logger, env = process.env) => {
  const problems = authSecretProblems(env);
  if (problems.length === 0) return;
  const strict = env.NODE_ENV === 'production' || env.NODE_ENV === 'staging';
  const message = `Unsafe token secrets: ${problems.join('; ')}. Generate each with: openssl rand -base64 48`;
  if (strict) {
    logger.error(message);
    throw new Error(message);
  }
  logger.warn(`${message} (allowed only because NODE_ENV is ${env.NODE_ENV || 'not set'})`);
};

module.exports = { MIN_SECRET_LENGTH, authSecretProblems, assertAuthSecrets };
