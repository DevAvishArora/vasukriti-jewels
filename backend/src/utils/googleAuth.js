/**
 * "Continue with Google": checks a Google Identity Services ID token.
 *
 * The browser gets the ID token (a JWT signed by Google) from Google's button and posts it to
 * POST /api/auth/google. google-auth-library checks Google's signature against Google's published
 * keys, that the audience is our GOOGLE_CLIENT_ID, that the issuer is accounts.google.com and that
 * it has not expired. We also require email_verified: Google vouches the person owns the address.
 */
const { OAuth2Client } = require('google-auth-library');

const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

/** A Google token we do not accept; `status` is the HTTP status to answer with. */
class GoogleAuthError extends Error {
  constructor(message, status = 401) {
    super(message);
    this.name = 'GoogleAuthError';
    this.status = status;
  }
}

let client = null;
let clientId = null;

const defaultVerifier = async (idToken, audience) => {
  if (!client || clientId !== audience) {
    client = new OAuth2Client(audience);
    clientId = audience;
  }
  const ticket = await client.verifyIdToken({ idToken, audience });
  return ticket.getPayload();
};

let verifier = defaultVerifier;

/** Replaces the verifier (tests stub Google); pass null to go back to google-auth-library. */
const setGoogleVerifier = (fn) => {
  verifier = fn || defaultVerifier;
};

const isGoogleSignInConfigured = () => Boolean(process.env.GOOGLE_CLIENT_ID);

/**
 * Checks an ID token and returns who it is for.
 * @returns {Promise<{ sub: string, email: string, name: string, picture: string }>}
 * @throws {GoogleAuthError}
 */
const verifyGoogleIdToken = async (idToken) => {
  const audience = process.env.GOOGLE_CLIENT_ID;
  if (!audience) throw new GoogleAuthError('Google sign-in is not available', 503);
  if (typeof idToken !== 'string' || idToken.length < 20 || idToken.length > 4096) {
    throw new GoogleAuthError('Google sign-in failed. Please try again.');
  }

  let payload;
  try {
    payload = await verifier(idToken, audience);
  } catch {
    throw new GoogleAuthError('Google sign-in failed. Please try again.');
  }

  // Checked again here, so a replaced verifier cannot weaken them
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (
    !payload ||
    payload.aud !== audience ||
    !ISSUERS.has(payload.iss) ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSeconds ||
    typeof payload.sub !== 'string' ||
    !payload.sub
  ) {
    throw new GoogleAuthError('Google sign-in failed. Please try again.');
  }
  if (payload.email_verified !== true || typeof payload.email !== 'string' || !payload.email) {
    throw new GoogleAuthError('Your Google account has no verified email address. Please sign in with your email instead.');
  }

  return {
    sub: payload.sub,
    email: payload.email.trim().toLowerCase(),
    name: typeof payload.name === 'string' ? payload.name : '',
    picture: typeof payload.picture === 'string' ? payload.picture : '',
  };
};

module.exports = { GoogleAuthError, verifyGoogleIdToken, setGoogleVerifier, isGoogleSignInConfigured };
