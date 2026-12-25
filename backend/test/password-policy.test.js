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
const { loginDelayMs, FREE_ATTEMPTS, MAX_PENDING } = require('../src/middleware/loginThrottle');
const { hashToken } = require('../src/utils/tokenUtils');
const Session = require('../src/models/Session');

// The per-account slowdown is real but short here, so the suite stays fast
process.env.LOGIN_THROTTLE_MAX_MS = '40';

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

  it('still signs in, and upgrades, an old account whose password is shorter than today\'s minimum', async () => {
    const { user } = await createUser();
    await User.updateOne({ _id: user._id }, { password: await bcrypt.hash('abc123', 4) });
    const res = await api(app).post('/api/auth/login').send({ email: user.email, password: 'abc123' });
    assert.equal(res.status, 200);
    const upgraded = await User.findById(user._id).select('+password');
    assert.ok(bcrypt.getRounds(upgraded.password) >= 10);
    assert.ok(await bcrypt.compare('abc123', upgraded.password));
  });

  it('a password changed while a login is checking the old one wins: no session for the old password', async () => {
    const { user } = await createUser();
    await User.updateOne({ _id: user._id }, { password: await bcrypt.hash('Kesar-Jhumka-26', 4) });
    const original = User.prototype.matchPassword;
    // Another request changes the password just after this login compared the old one
    User.prototype.matchPassword = async function (entered) {
      const matched = await original.call(this, entered);
      await User.updateOne({ _id: this._id }, { password: await bcrypt.hash('Mehendi-Green-77', 10) });
      return matched;
    };
    let res;
    try {
      res = await api(app).post('/api/auth/login').send({ email: user.email, password: 'Kesar-Jhumka-26' });
    } finally {
      User.prototype.matchPassword = original;
    }
    assert.equal(res.status, 401);
    const stored = await User.findById(user._id).select('+password');
    assert.ok(await bcrypt.compare('Mehendi-Green-77', stored.password), 'the re-hash did not bring the old password back');
    // Only the session createUser made is live; the login's was ended
    assert.equal(await Session.countDocuments({ user: user._id, revokedAt: null }), 1);
  });
});

describe('admin email changes', () => {
  it('a new email sent with isVerified: true still starts unverified', async () => {
    const admin = await createUser({ role: 'admin' });
    const { user } = await createUser();
    const res = await api(app, admin.token).put(`/api/users/${user._id}`).send({ email: 'other-inbox@example.com', isVerified: true });
    assert.equal(res.status, 200);
    assert.equal((await User.findById(user._id)).isVerified, false);
    // Without an email change the admin can still set the flag
    assert.equal((await api(app, admin.token).put(`/api/users/${user._id}`).send({ isVerified: true })).status, 200);
    assert.equal((await User.findById(user._id)).isVerified, true);
  });
});

describe('reset links', () => {
  it('a reset link sent before an email change cannot verify the new address', async () => {
    const { user, token } = await createUser({ isVerified: false });
    const forgot = await api(app).post('/api/auth/forgot-password').send({ email: user.email });
    assert.equal(forgot.status, 200);
    const issued = await User.findById(user._id).select('+resetPasswordToken +resetPasswordEmail');
    assert.equal(issued.resetPasswordEmail, user.email);

    const changed = await api(app, token)
      .put('/api/users/profile')
      .send({ email: 'brand-new@example.com', currentPassword: 'Kesar-Jhumka-26' });
    assert.equal(changed.status, 200);
    const after = await User.findById(user._id).select('+resetPasswordToken');
    assert.equal(after.resetPasswordToken, undefined, 'the email change cleared the reset link');
    assert.equal(after.isVerified, false);

    // Even a token still stored for the old address resets the password but proves nothing
    await User.updateOne(
      { _id: user._id },
      { resetPasswordToken: hashToken('old-link'), resetPasswordExpires: Date.now() + 60_000, resetPasswordEmail: user.email }
    );
    const reset = await api(app).post('/api/auth/reset-password').send({ token: 'old-link', newPassword: 'Mehendi-Green-77' });
    assert.equal(reset.status, 200);
    assert.equal((await User.findById(user._id)).isVerified, false);
  });

  it('an admin changing a user\'s email clears their reset and verification links', async () => {
    const admin = await createUser({ role: 'admin' });
    const { user } = await createUser();
    await User.updateOne({ _id: user._id }, { resetPasswordToken: hashToken('r'), resetPasswordExpires: Date.now() + 60_000, resetPasswordEmail: user.email });
    const res = await api(app, admin.token).put(`/api/users/${user._id}`).send({ email: 'moved@example.com' });
    assert.equal(res.status, 200);
    const stored = await User.findById(user._id).select('+resetPasswordToken');
    assert.equal(stored.resetPasswordToken, undefined);
    assert.equal(stored.isVerified, false);
    assert.equal((await api(app).post('/api/auth/reset-password').send({ token: 'r', newPassword: 'Mehendi-Green-77' })).status, 400);
  });

  it('a reset link issued before a password change is refused afterwards', async () => {
    const { user, token } = await createUser();
    await api(app).post('/api/auth/forgot-password').send({ email: user.email });
    await User.updateOne({ _id: user._id }, { resetPasswordToken: hashToken('pre-change') });
    const change = await api(app, token)
      .put('/api/users/change-password')
      .send({ currentPassword: 'Kesar-Jhumka-26', newPassword: 'Mehendi-Green-77' });
    assert.equal(change.status, 200);
    const reset = await api(app).post('/api/auth/reset-password').send({ token: 'pre-change', newPassword: 'Another-Pick-31' });
    assert.equal(reset.status, 400);
  });
});

describe('login limits', () => {
  it('never locks the owner out: 25 failures from attackers only slow the account, and the right password still works', async () => {
    const { user } = await createUser();
    const attempt = (password, ip) => api(app, undefined, ip).post('/api/auth/login').send({ email: user.email, password });
    // One attacker address: its strict per-IP limit refuses it after 10 tries
    const statuses = [];
    for (let i = 0; i < 25; i++) statuses.push((await attempt(`wrong-${i}-password`, '203.0.113.7')).status);
    assert.equal(statuses.filter((s) => s === 401).length, 10);
    assert.equal(statuses.filter((s) => s === 429).length, 15);
    // Many attacker addresses: every failure counts against the account, none locks it
    for (let i = 0; i < 25; i++) assert.equal((await attempt(`wrong-${i}-password`)).status, 401);
    assert.ok(loginDelayMs(user.email) > 0, 'logins for the account are slowed');
    // The owner, from their own address, signs in with the right password
    const owner = await attempt('Kesar-Jhumka-26', '198.51.100.20');
    assert.equal(owner.status, 200);
    assert.equal(loginDelayMs(user.email), 0, 'a successful login clears the count');
  });

  it('runs parallel attempts on one account one at a time, and refuses more than MAX_PENDING waiting', async () => {
    const { user } = await createUser();
    let checks = 0;
    const original = User.prototype.matchPassword;
    User.prototype.matchPassword = function (entered) {
      checks += 1;
      return original.call(this, entered);
    };
    let results;
    try {
      results = await Promise.all(
        Array.from({ length: 30 }, (_, i) =>
          api(app).post('/api/auth/login').send({ email: user.email, password: `wrong-${i}-password` })
        )
      );
    } finally {
      User.prototype.matchPassword = original;
    }
    const statuses = results.map((r) => r.status);
    assert.equal(statuses.filter((s) => s === 401).length, MAX_PENDING);
    assert.equal(statuses.filter((s) => s === 429).length, 30 - MAX_PENDING);
    assert.ok(checks <= MAX_PENDING, `${checks} password checks`);
  });

  it('lets the owner\'s recognised device and address past a full queue, but not another account\'s device', async () => {
    const { user } = await createUser();
    const other = await createUser();
    const first = await api(app, undefined, '198.51.100.20').post('/api/auth/login').send({ email: user.email, password: 'Kesar-Jhumka-26' });
    assert.equal(first.status, 200);
    const { deviceToken } = first.body.data;
    assert.ok(deviceToken);
    const otherDevice = (await api(app).post('/api/auth/login').send({ email: other.user.email, password: 'Kesar-Jhumka-26' })).body.data.deviceToken;

    const attack = Array.from({ length: 30 }, (_, i) =>
      api(app).post('/api/auth/login').send({ email: user.email, password: `wrong-${i}-password` })
    );
    const [fromDevice, fromHomeAddress, withOtherDevice] = await Promise.all([
      api(app).post('/api/auth/login').send({ email: user.email, password: 'Kesar-Jhumka-26', deviceToken }),
      api(app, undefined, '198.51.100.20').post('/api/auth/login').send({ email: user.email, password: 'Kesar-Jhumka-26' }),
      api(app).post('/api/auth/login').send({ email: user.email, password: 'wrong-again-pw', deviceToken: otherDevice }),
      ...attack,
    ]);
    assert.equal(fromDevice.status, 200);
    assert.equal(fromHomeAddress.status, 200);
    assert.notEqual(withOtherDevice.status, 200);
  });

  it('a password reset clears the account\'s failure count', async () => {
    const { user } = await createUser();
    for (let i = 0; i < FREE_ATTEMPTS + 3; i++) {
      await api(app).post('/api/auth/login').send({ email: user.email, password: `wrong-${i}-password` });
    }
    assert.ok(loginDelayMs(user.email) > 0);
    await User.updateOne({ _id: user._id }, { resetPasswordToken: hashToken('reset-1'), resetPasswordExpires: Date.now() + 60_000, resetPasswordEmail: user.email });
    assert.equal((await api(app).post('/api/auth/reset-password').send({ token: 'reset-1', newPassword: 'Mehendi-Green-77' })).status, 200);
    assert.equal(loginDelayMs(user.email), 0);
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
