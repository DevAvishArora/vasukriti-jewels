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
    // The Google Workspace domain the account belongs to, when it is one
    hd: typeof payload.hd === 'string' ? payload.hd.toLowerCase() : '',
  };
};

const GOOGLE_MAILBOX_DOMAINS = new Set(['gmail.com', 'googlemail.com']);

/**
 * True when Google is the authority for this address, so its say-so may attach the Google
 * identity to an existing account with that email: a Gmail address, or a Workspace account whose
 * domain (hd) is the address's own domain. For any other address Google only knows it was
 * verified once, which is not proof the person still owns the mailbox.
 */
const googleOwnsAddress = (identity) => {
  const domain = identity.email.split('@')[1] || '';
  return GOOGLE_MAILBOX_DOMAINS.has(domain) || (identity.hd !== '' && identity.hd === domain);
};

/**
 * Unlinks Google from every staff and admin account, and ends their sessions started with Google:
 * they never sign in with Google. Run at
 * startup (server.js), so links made before this rule, or written by hand, do not survive.
 * @returns {Promise<number>} how many accounts were unlinked
 */
const dropStaffGoogleLinks = async () => {
  const User = require('../models/User');
  const Session = require('../models/Session');
  const result = await User.updateMany(
    { role: { $in: ['staff', 'admin'] }, googleId: { $exists: true } },
    { $unset: { googleId: 1 } }
  );
  // And any live session a staff or admin account started with Google ends
  const staffIds = await User.find({ role: { $in: ['staff', 'admin'] } }).distinct('_id');
  await Session.updateMany(
    { user: { $in: staffIds }, method: 'google', revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: 'staff-google-session' } }
  );
  return result.modifiedCount;
};

module.exports = { dropStaffGoogleLinks, googleOwnsAddress, GoogleAuthError, verifyGoogleIdToken, setGoogleVerifier, isGoogleSignInConfigured };
