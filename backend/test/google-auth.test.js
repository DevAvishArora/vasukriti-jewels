/**
 * "Continue with Google": POST /auth/google with Google's verifier stubbed. New accounts, linking
 * to an existing account, the pre-hijacking guard for unverified accounts, and refused tokens.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, stopTestApp, resetDb, api, createUser } = require('./helpers/setup');

const User = require('../src/models/User');
const { setGoogleVerifier, dropStaffGoogleLinks } = require('../src/utils/googleAuth');
const { hashToken } = require('../src/utils/tokenUtils');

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
    const stored = await User.findById(first.body.data.user.id).select('+password');
    assert.equal(stored.password, undefined, 'an account made with Google has no password');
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
    const squatter = await createUser({ email: 'victim@gmail.com', isVerified: false });
    const res = await google(credential({ sub: 'g-3', email: 'victim@gmail.com', name: 'Real Owner' }));
    assert.equal(res.status, 200);
    assert.equal(res.body.data.user.isVerified, true);
    const oldPassword = await api(app).post('/api/auth/login').send({ email: 'victim@gmail.com', password: 'Kesar-Jhumka-26' });
    assert.equal(oldPassword.status, 401, "the squatter's password no longer works");
    const taken = await User.findOne({ email: 'victim@gmail.com' }).select('+password');
    assert.equal(taken.password, undefined, 'the password was removed');
    assert.ok(taken.sessionsValidAfter, 'earlier sessions were invalidated in the same write');
    assert.equal((await api(app).post('/api/auth/refresh-token').send({ refreshToken: squatter.refreshToken })).status, 401);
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
    await createUser({ email: 'off@gmail.com', isActive: false });
    assert.equal((await google(credential({ sub: 'g-8', email: 'off@gmail.com' }))).status, 403);
    const linked = await createUser({ email: 'linked@example.com' });
    await User.updateOne({ _id: linked.user._id }, { googleId: 'g-original' });
    assert.equal((await google(credential({ sub: 'g-other', email: 'linked@example.com' }))).status, 409);
  });

  it('links an existing account only when Google is the authority for the address', async () => {
    await createUser({ email: 'meera@outlook.com' });
    const outlook = await google(credential({ sub: 'g-10', email: 'meera@outlook.com' }));
    assert.equal(outlook.status, 409);
    assert.equal(outlook.body.message, 'Please sign in with your email and password.');
    // Nor is a new account made for an address Google is not the authority for
    assert.equal((await google(credential({ sub: 'g-10b', email: 'new@outlook.com' }))).status, 409);
    assert.equal(await User.countDocuments({ email: 'new@outlook.com' }), 0);
    const { user } = await createUser({ email: 'owner@atelier.in' });
    const workspace = await google(credential({ sub: 'g-11', email: 'owner@atelier.in', hd: 'atelier.in' }));
    assert.equal(workspace.status, 200);
    assert.equal(String(workspace.body.data.user.id), String(user._id));
    const otherHd = await createUser({ email: 'x@shop.in' });
    assert.ok(otherHd);
    assert.equal((await google(credential({ sub: 'g-12', email: 'x@shop.in', hd: 'elsewhere.in' }))).status, 409);
  });

  it('never links a staff or admin account', async () => {
    await createUser({ email: 'boss@gmail.com', role: 'admin' });
    await createUser({ email: 'helper@gmail.com', role: 'staff' });
    assert.equal((await google(credential({ sub: 'g-13', email: 'boss@gmail.com' }))).status, 409);
    assert.equal((await google(credential({ sub: 'g-14', email: 'helper@gmail.com' }))).status, 409);
  });

  it('matches only the exact address outside Gmail, never a lossy equivalent', async () => {
    const { user } = await createUser({ email: 'a.b@atelier.in' });
    const res = await google(credential({ sub: 'g-15', email: 'ab@atelier.in', hd: 'atelier.in' }));
    assert.equal(res.status, 200);
    assert.notEqual(String(res.body.data.user.id), String(user._id), 'a different mailbox gets its own account');
  });

  it('a Google link does not survive an email change: after the real owner resets, the old Google account is refused', async () => {
    // The attacker links their Google account, then moves the account to the victim's address
    const attacker = await google(credential({ sub: 'g-attacker', email: 'attacker@gmail.com' }));
    const accountId = attacker.body.data.user.id;
    await User.updateOne({ _id: accountId }, { password: await require('bcrypt').hash('Kesar-Jhumka-26', 10) });
    const moved = await api(app, attacker.body.data.token)
      .put('/api/users/profile')
      .send({ email: 'victim@example.com', currentPassword: 'Kesar-Jhumka-26' });
    assert.equal(moved.status, 200);
    assert.equal((await User.findById(accountId).select('+googleId')).googleId, undefined);
    // The victim, who owns the inbox, resets the password and so owns the account
    await User.updateOne(
      { _id: accountId },
      { resetPasswordToken: require('../src/utils/tokenUtils').hashToken('victim-reset'), resetPasswordExpires: Date.now() + 60_000, resetPasswordEmail: 'victim@example.com' }
    );
    assert.equal((await api(app).post('/api/auth/reset-password').send({ token: 'victim-reset', newPassword: 'Mehendi-Green-77' })).status, 200);
    // The attacker's Google sign-in no longer reaches it
    const again = await google(credential({ sub: 'g-attacker', email: 'attacker@gmail.com' }));
    assert.notEqual(String(again.body.data?.user?.id), String(accountId));
  });

  it('refuses a stale link to an unverified account whose email is no longer the Google address', async () => {
    const { user } = await createUser({ email: 'moved@example.com', isVerified: false });
    await User.updateOne({ _id: user._id }, { googleId: 'g-stale' });
    assert.equal((await google(credential({ sub: 'g-stale', email: 'original@gmail.com' }))).status, 409);
  });

  it('decides again from scratch when the address is registered during a first sign-in', async () => {
    const original = User.create.bind(User);
    User.create = async (doc) => {
      User.create = original;
      // Meanwhile a staff account takes the address
      await original({ fullName: 'Staff Member', email: doc.email, password: 'Kesar-Jhumka-26', role: 'staff', isVerified: true });
      return original(doc);
    };
    try {
      const res = await google(credential({ sub: 'g-race', email: 'race@gmail.com' }));
      assert.equal(res.status, 409, 'the staff account is not handed to the Google identity');
    } finally {
      User.create = original;
    }
  });

  it('nothing the unverified holder planted survives a takeover', async () => {
    const squatter = await createUser({ email: 'planted@gmail.com', isVerified: false, fullName: 'Squatter Name', phone: '9000000000' });
    await User.updateOne(
      { _id: squatter.user._id },
      {
        avatar: 'https://example.com/evil.png',
        addresses: [{ fullName: 'Squatter', phone: '9000000000', addressLine1: '1 Their Street', city: 'X', state: 'Y', pincode: '110001' }],
        loginCodeHash: 'planted',
      }
    );
    const res = await google(credential({ sub: 'g-planted', email: 'planted@gmail.com', name: 'Real Owner' }));
    assert.equal(res.status, 200);
    const stored = await User.findById(squatter.user._id).select('+loginCodeHash');
    assert.equal(stored.addresses.length, 0);
    assert.equal(stored.wishlist.length, 0);
    assert.equal(stored.phone, undefined);
    assert.equal(stored.avatar, '');
    assert.equal(stored.loginCodeHash, undefined);
    assert.equal(stored.fullName, 'Real Owner');
  });

  it('startup also ends staff and admin sessions that were started with Google', async () => {
    const staff = await createUser({ role: 'staff' });
    const { createSession } = require('../src/utils/sessions');
    const googleSession = await createSession(staff.user, { method: 'google' });
    await dropStaffGoogleLinks();
    assert.equal((await api(app, googleSession.token).get('/api/auth/me')).status, 401);
    assert.equal((await api(app, staff.token).get('/api/auth/me')).status, 200, 'their password session stays');
  });

  it('a session older than sessionsValidAfter is refused even if it was never revoked', async () => {
    const owner = await createUser({ email: 'kept@gmail.com' });
    await User.updateOne({ _id: owner.user._id }, { sessionsValidAfter: new Date(Date.now() + 1000) });
    assert.equal((await api(app, owner.token).get('/api/auth/me')).status, 401);
    assert.equal((await api(app).post('/api/auth/refresh-token').send({ refreshToken: owner.refreshToken })).status, 401);
  });

  it('a staff or admin account never signs in with Google, even if a link exists', async () => {
    const staff = await createUser({ email: 'linked-staff@gmail.com', role: 'staff' });
    await User.updateOne({ _id: staff.user._id }, { googleId: 'g-staff' });
    assert.equal((await google(credential({ sub: 'g-staff', email: 'linked-staff@gmail.com' }))).status, 409);
  });

  it('making a customer staff or admin removes their Google link, and startup removes old ones', async () => {
    const admin = await createUser({ role: 'admin' });
    const customer = await createUser({ email: 'promoted@gmail.com' });
    await User.updateOne({ _id: customer.user._id }, { googleId: 'g-promoted' });
    assert.equal((await api(app, admin.token).put(`/api/users/${customer.user._id}`).send({ role: 'staff' })).status, 200);
    assert.equal((await User.findById(customer.user._id).select('+googleId')).googleId, undefined);

    const old = await createUser({ email: 'old-admin@gmail.com', role: 'admin' });
    await User.updateOne({ _id: old.user._id }, { googleId: 'g-old-admin' });
    assert.equal(await dropStaffGoogleLinks(), 1);
    assert.equal((await User.findById(old.user._id).select('+googleId')).googleId, undefined);
  });

  it('a password reset keeps the Google link only for a Gmail address', async () => {
    const withReset = async (email) => {
      const { user } = await createUser({ email });
      await User.updateOne(
        { _id: user._id },
        { googleId: `g-${email}`, resetPasswordToken: hashToken(`r-${email}`), resetPasswordExpires: Date.now() + 60_000, resetPasswordEmail: email }
      );
      assert.equal((await api(app).post('/api/auth/reset-password').send({ token: `r-${email}`, newPassword: 'Mehendi-Green-77' })).status, 200);
      return (await User.findById(user._id).select('+googleId')).googleId;
    };
    assert.equal(await withReset('keeps@gmail.com'), 'g-keeps@gmail.com');
    assert.equal(await withReset('drops@atelier.in'), undefined);
  });

  it('answers 503 when Google sign-in is not configured', async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    assert.equal((await google(credential({ sub: 'g-9', email: 'e@example.com' }))).status, 503);
  });
});
