/**
 * Sign-in sessions: refresh-token rotation and reuse detection, logout, and the sessions a
 * password change or reset ends. Also tokens from before sessions existed, and forged tokens.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { startTestApp, stopTestApp, resetDb, api, createUser } = require('./helpers/setup');

const User = require('../src/models/User');
const Session = require('../src/models/Session');
const { hashToken } = require('../src/utils/tokenUtils');
const { ROTATION_GRACE_MS, MAX_SESSIONS_PER_USER, durationSeconds } = require('../src/utils/sessions');

const PASSWORD = 'Kesar-Jhumka-26';
let app;

before(async () => {
  app = await startTestApp();
});
after(stopTestApp);
beforeEach(() => resetDb());

const me = (token) => api(app, token).get('/api/auth/me');
const refresh = (refreshToken) => api(app).post('/api/auth/refresh-token').send({ refreshToken });
const login = (email, password = PASSWORD) => api(app).post('/api/auth/login').send({ email, password });

describe('refresh-token rotation', () => {
  it('gives a new refresh token on every refresh, and the new one works', async () => {
    const { refreshToken } = await createUser();
    const first = await refresh(refreshToken);
    assert.equal(first.status, 200);
    assert.notEqual(first.body.data.refreshToken, refreshToken);
    const second = await refresh(first.body.data.refreshToken);
    assert.equal(second.status, 200);
    assert.equal((await me(second.body.data.token)).status, 200);
  });

  it('lets a second tab refresh with the same token a moment later', async () => {
    const { refreshToken } = await createUser();
    const [a, b] = await Promise.all([refresh(refreshToken), refresh(refreshToken)]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    // Both tabs now hold the current token: either can refresh again
    assert.equal((await refresh(b.body.data.refreshToken)).status, 200);
  });

  it('ends the whole session when a replaced refresh token is used again after the grace period', async () => {
    const { user, refreshToken } = await createUser();
    const rotated = await refresh(refreshToken);
    assert.equal(rotated.status, 200);
    await Session.updateOne({ user: user._id }, { rotatedAt: new Date(Date.now() - ROTATION_GRACE_MS - 1000) });

    // Someone replays the old token: refused, and the session is revoked for everyone
    assert.equal((await refresh(refreshToken)).status, 401);
    assert.equal((await refresh(rotated.body.data.refreshToken)).status, 401, 'the thief and the owner are both out');
    assert.equal((await me(rotated.body.data.token)).status, 401, 'access tokens of the session stop working too');
    const stored = await Session.findOne({ user: user._id });
    assert.equal(stored.revokedReason, 'refresh-token-reuse');
  });

  it('refuses refresh tokens from before sessions, forged ones and access tokens', async () => {
    const { user, token } = await createUser();
    const legacy = jwt.sign({ id: user._id }, process.env.JWT_REFRESH_SECRET, { expiresIn: '1d' });
    assert.equal((await refresh(legacy)).status, 401);
    const forged = jwt.sign({ id: String(user._id), sid: 'x', jti: 'y', typ: 'refresh' }, 'not-the-secret');
    assert.equal((await refresh(forged)).status, 401);
    assert.equal((await refresh(token)).status, 401);
    const unsigned = jwt.sign({ id: String(user._id), sid: 'x', jti: 'y', typ: 'refresh' }, null, { algorithm: 'none' });
    assert.equal((await refresh(unsigned)).status, 401);
  });

  it('refuses access tokens from before sessions and unsigned ones', async () => {
    const { user } = await createUser();
    const legacy = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '15m' });
    assert.equal((await me(legacy)).status, 401);
    const unsigned = jwt.sign({ id: String(user._id), sid: 'x', typ: 'access' }, null, { algorithm: 'none' });
    assert.equal((await me(unsigned)).status, 401);
  });

  it('never lets a refresh token outlive its session', async () => {
    const { user, refreshToken } = await createUser();
    await Session.updateOne({ user: user._id }, { expiresAt: new Date(Date.now() - 1000) });
    assert.equal((await refresh(refreshToken)).status, 401);
  });

  it('keeps at most MAX_SESSIONS_PER_USER live sessions per user, ending the oldest', async () => {
    const { user, token: oldest } = await createUser();
    for (let i = 0; i < MAX_SESSIONS_PER_USER; i++) {
      assert.equal((await login(user.email)).status, 200);
    }
    assert.equal(await Session.countDocuments({ user: user._id, revokedAt: null }), MAX_SESSIONS_PER_USER);
    assert.equal((await me(oldest)).status, 401);
  });

  it('reads token lifetimes written the way jsonwebtoken accepts them', () => {
    assert.equal(durationSeconds('7d', 1), 7 * 86400);
    assert.equal(durationSeconds('15m', 1), 900);
    assert.equal(durationSeconds('3600', 1), 3600);
    assert.equal(durationSeconds('soon', 42), 42);
    assert.equal(durationSeconds(undefined, 42), 42);
  });
});

describe('logout', () => {
  it('ends the session: its access and refresh tokens stop working, other devices stay in', async () => {
    const phone = await createUser();
    const laptop = await login(phone.user.email);
    const out = await api(app, phone.token).post('/api/auth/logout').send({ refreshToken: phone.refreshToken });
    assert.equal(out.status, 200);
    assert.equal((await me(phone.token)).status, 401);
    assert.equal((await refresh(phone.refreshToken)).status, 401);
    assert.equal((await me(laptop.body.data.token)).status, 200);
  });

  it('works with only the access token, and always answers 200', async () => {
    const { token } = await createUser();
    assert.equal((await api(app, token).post('/api/auth/logout').send({})).status, 200);
    assert.equal((await me(token)).status, 401);
    assert.equal((await api(app).post('/api/auth/logout').send({ refreshToken: 'junk' })).status, 200);
    assert.equal((await api(app).post('/api/auth/logout').send({})).status, 200);
  });

  it('cannot end another user\'s session with a forged token', async () => {
    const victim = await createUser();
    const victimSession = await Session.findOne({ user: victim.user._id });
    const forged = jwt.sign(
      { id: String(victim.user._id), sid: String(victimSession._id), jti: 'x', typ: 'refresh' },
      'not-the-secret'
    );
    await api(app).post('/api/auth/logout').send({ refreshToken: forged });
    assert.equal((await me(victim.token)).status, 200);
  });
});

describe('sessions ended by a password change or reset', () => {
  it('a password change signs out every other device and keeps this one', async () => {
    const here = await createUser();
    const elsewhere = await login(here.user.email);
    const res = await api(app, here.token)
      .put('/api/users/change-password')
      .send({ currentPassword: PASSWORD, newPassword: 'Mehendi-Green-77' });
    assert.equal(res.status, 200);
    assert.match(res.body.message, /signed out on your other devices/);
    assert.equal((await me(here.token)).status, 200);
    assert.equal((await refresh(here.refreshToken)).status, 200);
    assert.equal((await me(elsewhere.body.data.token)).status, 401);
    assert.equal((await refresh(elsewhere.body.data.refreshToken)).status, 401);
  });

  it('a password reset signs out every device and proves the email', async () => {
    const { user, token, refreshToken } = await createUser({ isVerified: false });
    await User.updateOne(
      { _id: user._id },
      { resetPasswordToken: hashToken('reset-me'), resetPasswordExpires: Date.now() + 60_000, resetPasswordEmail: user.email }
    );
    const res = await api(app).post('/api/auth/reset-password').send({ token: 'reset-me', newPassword: 'Mehendi-Green-77' });
    assert.equal(res.status, 200);
    assert.equal((await me(token)).status, 401);
    assert.equal((await refresh(refreshToken)).status, 401);
    assert.equal((await User.findById(user._id)).isVerified, true);
  });

  it("changing a user's role ends their sessions at once", async () => {
    const admin = await createUser({ role: 'admin' });
    const promoted = await createUser();
    assert.equal((await api(app, admin.token).put(`/api/users/${promoted.user._id}`).send({ role: 'staff' })).status, 200);
    assert.equal((await me(promoted.token)).status, 401);
    assert.equal((await refresh(promoted.refreshToken)).status, 401);
    assert.equal((await login(promoted.user.email)).status, 200, 'they sign in again with the new role');
  });

  it('a password change or email change loses to a change of the account made meanwhile', async () => {
    const here = await createUser();
    const original = User.prototype.matchPassword;
    // Another request (e.g. a Google takeover) changes the account just after the password check
    User.prototype.matchPassword = async function (entered) {
      const matched = await original.call(this, entered);
      await User.updateOne({ _id: this._id }, { sessionsValidAfter: new Date(Date.now() - 60_000) });
      return matched;
    };
    let change;
    let email;
    try {
      change = await api(app, here.token).put('/api/users/change-password').send({ currentPassword: PASSWORD, newPassword: 'Mehendi-Green-77' });
      email = await api(app, here.token).put('/api/users/profile').send({ email: 'elsewhere@example.com', currentPassword: PASSWORD });
    } finally {
      User.prototype.matchPassword = original;
    }
    assert.equal(change.status, 401);
    assert.equal(email.status, 401);
    const stored = await User.findById(here.user._id).select('+password');
    assert.ok(await require('bcrypt').compare(PASSWORD, stored.password), 'the password was not changed');
    assert.equal(stored.email, here.user.email, 'the email was not changed');
  });

  it('deactivating a user ends their sessions at once', async () => {
    const admin = await createUser({ role: 'admin' });
    const staff = await createUser({ role: 'staff' });
    assert.equal((await api(app, admin.token).patch(`/api/users/${staff.user._id}/toggle-status`)).status, 200);
    assert.equal((await me(staff.token)).status, 401);
    assert.equal((await refresh(staff.refreshToken)).status, 401);
  });
});
