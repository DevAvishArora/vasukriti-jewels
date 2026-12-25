/**
 * "Continue with Google": POST /auth/google with Google's verifier stubbed. New accounts, linking
 * to an existing account, the pre-hijacking guard for unverified accounts, and refused tokens.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, stopTestApp, resetDb, api, createUser } = require('./helpers/setup');

const User = require('../src/models/User');
const { setGoogleVerifier } = require('../src/utils/googleAuth');

const CLIENT_ID = 'dummy-client-id.apps.googleusercontent.com';
let app;
/** What the stubbed Google says each credential is, by credential. */
let identities;

before(async () => {
  app = await startTestApp();
  setGoogleVerifier(async (idToken, audience) => {
    const identity = identities[idToken];
    if (!identity) throw new Error('Invalid token signature');
    return {
      iss: 'https://accounts.google.com',
      aud: audience,
      exp: Math.floor(Date.now() / 1000) + 3600,
      email_verified: true,
      ...identity,
    };
  });
});
after(async () => {
  setGoogleVerifier(null);
  delete process.env.GOOGLE_CLIENT_ID;
  await stopTestApp();
});
beforeEach(async () => {
  await resetDb();
  process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
  identities = {};
});

const credential = (identity) => {
  const token = `google-id-token-${Object.keys(identities).length}-xxxxxxxxxx`;
  identities[token] = identity;
  return token;
};
const google = (token) => api(app).post('/api/auth/google').send({ credential: token });

describe('POST /auth/google', () => {
  it('creates a verified customer on first sign-in and signs the same account in again', async () => {
    const first = await google(credential({ sub: 'g-1', email: 'Meera.Shah@gmail.com', name: 'Meera Shah' }));
    assert.equal(first.status, 200);
    assert.equal(first.body.data.user.isVerified, true);
    assert.equal(first.body.data.user.role, 'customer');
    assert.equal((await api(app, first.body.data.token).get('/api/auth/me')).status, 200);
    const again = await google(credential({ sub: 'g-1', email: 'meera.shah@gmail.com', name: 'Meera Shah' }));
    assert.equal(String(again.body.data.user.id), String(first.body.data.user.id));
    assert.equal(await User.countDocuments(), 1);
  });

  it('links to an existing verified account with the same (normalised) email, keeping its password', async () => {
    const { user } = await createUser({ email: 'meerashah@gmail.com' });
    const res = await google(credential({ sub: 'g-2', email: 'meera.shah@gmail.com', name: 'Meera Shah' }));
    assert.equal(res.status, 200);
    assert.equal(String(res.body.data.user.id), String(user._id));
    const login = await api(app).post('/api/auth/login').send({ email: user.email, password: 'Kesar-Jhumka-26' });
    assert.equal(login.status, 200);
  });

  it('takes an unverified account back from whoever signed up with the address first', async () => {
    // Someone registered the victim's address with their own password and never verified it
    const squatter = await createUser({ email: 'victim@example.com', isVerified: false });
    const res = await google(credential({ sub: 'g-3', email: 'victim@example.com', name: 'Real Owner' }));
    assert.equal(res.status, 200);
    assert.equal(res.body.data.user.isVerified, true);
    const oldPassword = await api(app).post('/api/auth/login').send({ email: 'victim@example.com', password: 'Kesar-Jhumka-26' });
    assert.equal(oldPassword.status, 401, "the squatter's password no longer works");
    assert.equal((await api(app, squatter.token).get('/api/auth/me')).status, 401, 'their session is over');
  });

  it('refuses tokens Google did not sign, for another app, expired, or without a verified email', async () => {
    assert.equal((await google('not-a-real-google-token-xxxx')).status, 401);
    assert.equal((await google(credential({ sub: 'g-4', email: 'a@example.com', email_verified: false }))).status, 401);
    assert.equal((await google(credential({ sub: 'g-5', email: 'b@example.com', aud: 'someone-else.apps.googleusercontent.com' }))).status, 401);
    assert.equal((await google(credential({ sub: 'g-6', email: 'c@example.com', iss: 'evil.example.com' }))).status, 401);
    assert.equal((await google(credential({ sub: 'g-7', email: 'd@example.com', exp: 1 }))).status, 401);
    assert.equal((await api(app).post('/api/auth/google').send({})).status, 400);
    assert.equal(await User.countDocuments(), 0);
  });

  it('refuses a deactivated account and an email linked to another Google account', async () => {
    await createUser({ email: 'off@example.com', isActive: false });
    assert.equal((await google(credential({ sub: 'g-8', email: 'off@example.com' }))).status, 403);
    const linked = await createUser({ email: 'linked@example.com' });
    await User.updateOne({ _id: linked.user._id }, { googleId: 'g-original' });
    assert.equal((await google(credential({ sub: 'g-other', email: 'linked@example.com' }))).status, 409);
  });

  it('answers 503 when Google sign-in is not configured', async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    assert.equal((await google(credential({ sub: 'g-9', email: 'e@example.com' }))).status, 503);
  });
});
