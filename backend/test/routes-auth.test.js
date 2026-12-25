/**
 * Auth routes end to end: register, login, me, refresh, forgot/reset password, verify email,
 * resend verification, and the health probes. Email budgets and speed are in accounts.test.js.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { startTestApp, stopTestApp, resetDb, api, createUser } = require('./helpers/setup');

const User = require('../src/models/User');
const { hashToken } = require('../src/utils/tokenUtils');

let app;

before(async () => {
  app = await startTestApp();
});
after(stopTestApp);
beforeEach(() => resetDb());

const signup = (overrides = {}) =>
  api(app).post('/api/auth/register').send({ fullName: 'Nisha Verma', email: 'nisha@example.com', password: 'Kesar-Jhumka-26', ...overrides });

describe('register and login', () => {
  it('registers an unverified customer with tokens, then logs in and reads /me', async () => {
    const reg = await signup({ phone: '98765 43210' });
    assert.equal(reg.status, 201);
    assert.equal(reg.body.data.user.role, 'customer');
    assert.equal(reg.body.data.user.isVerified, false);
    assert.ok(reg.body.data.token && reg.body.data.refreshToken);

    const login = await api(app).post('/api/auth/login').send({ email: 'NISHA@example.com', password: 'Kesar-Jhumka-26' });
    assert.equal(login.status, 200);
    const me = await api(app, login.body.data.token).get('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.data.user.email, 'nisha@example.com');
    assert.equal(me.body.data.user.password, undefined);
  });

  it('never lets a signup choose its role or verification', async () => {
    const reg = await signup({ role: 'admin', isVerified: true, isActive: true });
    assert.equal(reg.status, 201);
    const stored = await User.findOne({ email: 'nisha@example.com' });
    assert.equal(stored.role, 'customer');
    assert.equal(stored.isVerified, false);
  });

  it('refuses a duplicate email, a short password, a missing name and a bad phone with 400', async () => {
    await signup();
    assert.equal((await signup()).status, 400);
    assert.equal((await signup({ email: 'b@example.com', password: '123' })).status, 400);
    assert.equal((await signup({ email: 'c@example.com', fullName: '' })).status, 400);
    assert.equal((await signup({ email: 'd@example.com', phone: '12' })).status, 400);
    assert.equal((await signup({ email: 'e@example.com', password: { $gt: '' } })).status, 400);
    assert.equal(await User.countDocuments(), 1);
  });

  it('answers 401 with one message for a wrong password and an unknown email', async () => {
    await signup();
    const wrong = await api(app).post('/api/auth/login').send({ email: 'nisha@example.com', password: 'nope' });
    const unknown = await api(app).post('/api/auth/login').send({ email: 'ghost@example.com', password: 'nope' });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.body.message, unknown.body.message);
  });

  it('refuses a deactivated account with 403, and malformed login bodies with 400', async () => {
    const { user } = await createUser({ isActive: false });
    assert.equal((await api(app).post('/api/auth/login').send({ email: user.email, password: 'Kesar-Jhumka-26' })).status, 403);
    assert.equal((await api(app).post('/api/auth/login').send({ email: user.email, password: ['x'] })).status, 400);
    assert.equal((await api(app).post('/api/auth/login').send({ email: { $ne: null }, password: 'x' })).status, 400);
  });
});

describe('tokens', () => {
  it('exchanges a refresh token for new tokens', async () => {
    const reg = await signup();
    const res = await api(app).post('/api/auth/refresh-token').send({ refreshToken: reg.body.data.refreshToken });
    assert.equal(res.status, 200);
    assert.equal((await api(app, res.body.data.token).get('/api/auth/me')).status, 200);
  });

  it('keeps access and refresh tokens apart', async () => {
    const reg = await signup();
    assert.equal((await api(app, reg.body.data.refreshToken).get('/api/auth/me')).status, 401);
    const asRefresh = await api(app).post('/api/auth/refresh-token').send({ refreshToken: reg.body.data.token });
    assert.equal(asRefresh.status, 401);
  });

  it('refuses a refresh for a deleted or deactivated user, and a missing token', async () => {
    const inactive = await createUser();
    await User.updateOne({ _id: inactive.user._id }, { isActive: false });
    const refresh = (refreshToken) => api(app).post('/api/auth/refresh-token').send({ refreshToken });
    assert.equal((await refresh(inactive.refreshToken)).status, 403);
    assert.equal((await refresh(inactive.refreshToken)).status, 401, 'the refused session is over');
    const deleted = await createUser();
    await User.deleteOne({ _id: deleted.user._id });
    assert.equal((await refresh(deleted.refreshToken)).status, 401);
    assert.equal((await api(app).post('/api/auth/refresh-token').send({})).status, 400);
  });

  it('refuses a token signed with another secret', async () => {
    const { user } = await createUser();
    const forged = jwt.sign({ id: user._id }, 'not-the-secret');
    assert.equal((await api(app, forged).get('/api/auth/me')).status, 401);
  });
});

describe('password reset', () => {
  const withResetToken = async (raw, expiresInMs = 60 * 60 * 1000) => {
    const { user } = await createUser();
    await User.updateOne(
      { _id: user._id },
      { resetPasswordToken: hashToken(raw), resetPasswordExpires: Date.now() + expiresInMs }
    );
    return user;
  };

  it('forgot-password answers the same for any email and stores a reset token for a real one', async () => {
    const { user } = await createUser();
    const real = await api(app).post('/api/auth/forgot-password').send({ email: user.email });
    const ghost = await api(app).post('/api/auth/forgot-password').send({ email: 'ghost@example.com' });
    assert.equal(real.status, 200);
    assert.deepEqual(real.body, ghost.body);
    const stored = await User.findById(user._id).select('+resetPasswordToken');
    assert.ok(stored.resetPasswordToken);
    assert.equal((await api(app).post('/api/auth/forgot-password').send({ email: 'nope' })).status, 400);
  });

  it('resets the password once with a valid token', async () => {
    const user = await withResetToken('reset-me');
    const res = await api(app).post('/api/auth/reset-password').send({ token: 'reset-me', newPassword: 'Br4ndNew!' });
    assert.equal(res.status, 200);
    assert.equal((await api(app).post('/api/auth/login').send({ email: user.email, password: 'Br4ndNew!' })).status, 200);
    const again = await api(app).post('/api/auth/reset-password').send({ token: 'reset-me', newPassword: 'Other123!' });
    assert.equal(again.status, 400, 'a reset token works once');
  });

  it('refuses an expired or unknown token, and a short new password', async () => {
    const user = await withResetToken('old-token', -1000);
    assert.equal((await api(app).post('/api/auth/reset-password').send({ token: 'old-token', newPassword: 'Br4ndNew!' })).status, 400);
    assert.equal((await api(app).post('/api/auth/reset-password').send({ token: 'made-up', newPassword: 'Br4ndNew!' })).status, 400);
    await withResetToken('fresh');
    assert.equal((await api(app).post('/api/auth/reset-password').send({ token: 'fresh', newPassword: '123' })).status, 400);
    assert.equal((await api(app).post('/api/auth/login').send({ email: user.email, password: 'Kesar-Jhumka-26' })).status, 200);
  });
});

describe('email verification', () => {
  it('verifies with a valid token once, and refuses unknown or expired tokens', async () => {
    const { user } = await createUser({ isVerified: false });
    await User.updateOne(
      { _id: user._id },
      { verificationToken: hashToken('verify-me'), verificationTokenExpires: Date.now() + 60000, verificationEmail: user.email }
    );
    assert.equal((await api(app).get('/api/auth/verify-email/verify-me')).status, 200);
    assert.equal((await User.findById(user._id)).isVerified, true);
    assert.equal((await api(app).get('/api/auth/verify-email/verify-me')).status, 400);

    const late = await createUser({ isVerified: false });
    await User.updateOne(
      { _id: late.user._id },
      { verificationToken: hashToken('late'), verificationTokenExpires: Date.now() - 1, verificationEmail: late.user.email }
    );
    assert.equal((await api(app).get('/api/auth/verify-email/late')).status, 400);
    assert.equal((await User.findById(late.user._id)).isVerified, false);
  });

  it('a token verifies only the address it was sent to', async () => {
    const { user } = await createUser({ isVerified: false });
    // Issued for an earlier address, or before tokens recorded their address
    await User.updateOne(
      { _id: user._id },
      { verificationToken: hashToken('old-address'), verificationTokenExpires: Date.now() + 60000, verificationEmail: 'earlier@example.com' }
    );
    assert.equal((await api(app).get('/api/auth/verify-email/old-address')).status, 400);
    await User.updateOne({ _id: user._id }, { verificationToken: hashToken('no-address'), $unset: { verificationEmail: 1 } });
    assert.equal((await api(app).get('/api/auth/verify-email/no-address')).status, 400);
    assert.equal((await User.findById(user._id)).isVerified, false);
  });

  it('a resent token records the current address, and is written only while the account is unverified', async () => {
    const { user, token } = await createUser({ isVerified: false });
    assert.equal((await api(app, token).post('/api/auth/resend-verification')).status, 200);
    const stored = await User.findById(user._id).select('+verificationEmail +verificationToken');
    assert.equal(stored.verificationEmail, user.email);
    assert.ok(stored.verificationToken);

    // Verified by another request between the read and the write: nothing is written or sent
    const transporter = require('../src/config/email');
    const sent = [];
    const stubbed = transporter.sendMail;
    transporter.sendMail = async (mail) => {
      sent.push(mail);
      return { messageId: 'captured' };
    };
    const original = User.updateOne.bind(User);
    User.updateOne = async (...args) => {
      User.updateOne = original;
      await User.collection.updateOne({ _id: user._id }, { $set: { isVerified: true } });
      return original(...args);
    };
    let res;
    try {
      res = await api(app, token).post('/api/auth/resend-verification');
    } finally {
      User.updateOne = original;
      transporter.sendMail = stubbed;
    }
    assert.equal(res.status, 409);
    assert.equal(sent.length, 0);
  });

  it('resends a verification email to an unverified user and refuses a verified one', async () => {
    const unverified = await createUser({ isVerified: false });
    assert.equal((await api(app, unverified.token).post('/api/auth/resend-verification')).status, 200);
    const verified = await createUser();
    assert.equal((await api(app, verified.token).post('/api/auth/resend-verification')).status, 400);
  });
});

describe('health probes', () => {
  it('report liveness, readiness and health without a login', async () => {
    assert.equal((await api(app).get('/api/live')).body.status, 'alive');
    const ready = await api(app).get('/api/ready');
    assert.equal(ready.status, 200);
    assert.equal(ready.body.database, 'connected');
    const health = await api(app).get('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.database, 'connected');
    assert.equal((await api(app).get('/health')).status, 200);
  });
});
