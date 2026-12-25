/**
 * Password rules (length, common passwords, not the email or name) wherever a password is chosen,
 * the bcrypt cost and its upgrade at login, and the login limits per account.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const { startTestApp, stopTestApp, resetDb, api, createUser } = require('./helpers/setup');

const User = require('../src/models/User');
const { passwordProblem } = require('../src/utils/passwordPolicy');

let app;

before(async () => {
  app = await startTestApp();
});
after(stopTestApp);
beforeEach(() => resetDb());

describe('passwordProblem', () => {
  it('accepts a long, unusual password or passphrase, with no composition rules', () => {
    for (const ok of ['Kesar-Jhumka-26', 'emerald bangles at dusk', 'zq8vt0pmwk', 'मेरा पासवर्ड सुरक्षित']) {
      assert.equal(passwordProblem(ok), null, ok);
    }
  });

  it('refuses short, common and repetitive passwords, with common words followed by digits', () => {
    for (const bad of ['', 'Ab1!', '1234567', '12345678', 'password', 'Password123!', 'Passw0rd!', 'qwerty123', 'iloveyou', 'aaaaaaaaaa', 'Vasukriti2026']) {
      assert.notEqual(passwordProblem(bad), null, bad);
    }
    assert.notEqual(passwordProblem('x'.repeat(129)), null);
  });

  it('refuses the account\'s own email or name', () => {
    assert.notEqual(passwordProblem('meera.shah@example.com', { email: 'meera.shah@example.com' }), null);
    assert.notEqual(passwordProblem('meera.shah2026', { email: 'meera.shah@example.com' }), null);
    assert.notEqual(passwordProblem('MeeraShah99', { fullName: 'Meera Shah' }), null);
  });
});

describe('the rules at every place a password is chosen', () => {
  it('signup refuses a common password and a 7-character one', async () => {
    const base = { fullName: 'Meera Shah', email: 'meera@example.com' };
    for (const password of ['Password1', 'Kesar-1']) {
      const res = await api(app).post('/api/auth/register').send({ ...base, password });
      assert.equal(res.status, 400, password);
      assert.equal(res.body.errors[0].field, 'password');
    }
    assert.equal((await api(app).post('/api/auth/register').send({ ...base, password: 'Kesar-Jhumka-26' })).status, 201);
  });

  it('change-password and an admin creating staff follow the same rules', async () => {
    const { token } = await createUser();
    const weak = await api(app, token).put('/api/users/change-password').send({ currentPassword: 'Kesar-Jhumka-26', newPassword: 'password1' });
    assert.equal(weak.status, 400);
    const admin = await createUser({ role: 'admin' });
    const staff = await api(app, admin.token)
      .post('/api/users')
      .send({ fullName: 'New Staff', email: 'staff@example.com', password: '12345678', role: 'staff' });
    assert.equal(staff.status, 400);
  });
});

describe('password hashing', () => {
  it('hashes with at least cost 10, and upgrades a weaker stored hash at login', async () => {
    const { user } = await createUser();
    const stored = await User.findById(user._id).select('+password');
    assert.ok(bcrypt.getRounds(stored.password) >= 10);

    // An account saved at cost 4 long ago
    await User.updateOne({ _id: user._id }, { password: await bcrypt.hash('Kesar-Jhumka-26', 4) });
    const res = await api(app).post('/api/auth/login').send({ email: user.email, password: 'Kesar-Jhumka-26' });
    assert.equal(res.status, 200);
    const upgraded = await User.findById(user._id).select('+password');
    assert.ok(bcrypt.getRounds(upgraded.password) >= 10);
    assert.ok(await bcrypt.compare('Kesar-Jhumka-26', upgraded.password));
  });
});

describe('login limits', () => {
  it('locks an account\'s password logins after 20 failures from many addresses, and not on successes', async () => {
    const { user } = await createUser();
    const attempt = (password) => api(app).post('/api/auth/login').send({ email: user.email, password });
    // Successful logins never count
    for (let i = 0; i < 3; i++) assert.equal((await attempt('Kesar-Jhumka-26')).status, 200);
    // Each failure from a different address (api() sends a new client IP every call)
    for (let i = 0; i < 20; i++) assert.equal((await attempt(`wrong-${i}-password`)).status, 401);
    const locked = await attempt('Kesar-Jhumka-26');
    assert.equal(locked.status, 429);
    // Another account is unaffected
    const other = await createUser();
    assert.equal((await api(app).post('/api/auth/login').send({ email: other.user.email, password: 'Kesar-Jhumka-26' })).status, 200);
  });

  it('answers an unknown email and a wrong password alike, and takes comparable time', async () => {
    const { user } = await createUser();
    const time = async (email) => {
      const started = process.hrtime.bigint();
      const res = await api(app).post('/api/auth/login').send({ email, password: 'Not-the-password-9' });
      return { res, ms: Number(process.hrtime.bigint() - started) / 1e6 };
    };
    await time('warm-up@example.com');
    const known = await time(user.email);
    const unknown = await time('nobody-here@example.com');
    assert.equal(known.res.status, 401);
    assert.equal(unknown.res.status, 401);
    assert.equal(known.res.body.message, unknown.res.body.message);
    // A bcrypt comparison runs for an unknown email too (it used to answer in ~1 ms)
    assert.ok(unknown.ms > known.ms / 4, `unknown ${unknown.ms} ms vs known ${known.ms} ms`);
  });
});
