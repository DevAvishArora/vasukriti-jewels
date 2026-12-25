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
const { ACCOUNT_FAILURE_LIMIT, PAUSED_MESSAGE, PAUSED_CODE_ATTEMPT_LIMIT } = require('../src/middleware/loginThrottle');
const { hashToken } = require('../src/utils/tokenUtils');
const Session = require('../src/models/Session');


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

describe('reset and verification race an email change', () => {
  /** Makes the next User.updateOne first move the account to another address, as a parallel request would. */
  const emailChangesBeforeNextWrite = (userId) => {
    const original = User.updateOne.bind(User);
    User.updateOne = async (...args) => {
      User.updateOne = original;
      await User.collection.updateOne({ _id: userId }, { $set: { email: 'moved-meanwhile@example.com' } });
      return original(...args);
    };
    return () => {
      User.updateOne = original;
    };
  };

  it('a reset whose account changed email meanwhile is refused and changes nothing', async () => {
    const { user } = await createUser({ isVerified: false });
    await User.updateOne(
      { _id: user._id },
      { resetPasswordToken: hashToken('race-reset'), resetPasswordExpires: Date.now() + 60_000, resetPasswordEmail: user.email }
    );
    const restore = emailChangesBeforeNextWrite(user._id);
    let res;
    try {
      res = await api(app).post('/api/auth/reset-password').send({ token: 'race-reset', newPassword: 'Mehendi-Green-77' });
    } finally {
      restore();
    }
    assert.equal(res.status, 400);
    const stored = await User.findById(user._id).select('+password');
    assert.equal(stored.isVerified, false);
    assert.ok(await bcrypt.compare('Kesar-Jhumka-26', stored.password));
  });

  it('a verification link whose account changed email meanwhile verifies nothing', async () => {
    const { user } = await createUser({ isVerified: false });
    await User.updateOne({ _id: user._id }, { verificationToken: hashToken('race-verify'), verificationTokenExpires: Date.now() + 60_000 });
    const restore = emailChangesBeforeNextWrite(user._id);
    let res;
    try {
      res = await api(app).get('/api/auth/verify-email/race-verify');
    } finally {
      restore();
    }
    assert.equal(res.status, 400);
    assert.equal((await User.findById(user._id)).isVerified, false);
  });
});

describe('reset of an unverified account', () => {
  it('drops what the unverified holder planted when the inbox owner resets', async () => {
    const { user } = await createUser({ isVerified: false, phone: '9000000000' });
    await User.updateOne(
      { _id: user._id },
      {
        addresses: [{ fullName: 'Squatter', phone: '9000000000', addressLine1: '1 Their Street', city: 'X', state: 'Y', pincode: '110001' }],
        resetPasswordToken: hashToken('owner-reset'),
        resetPasswordExpires: Date.now() + 60_000,
        resetPasswordEmail: user.email,
      }
    );
    assert.equal((await api(app).post('/api/auth/reset-password').send({ token: 'owner-reset', newPassword: 'Mehendi-Green-77' })).status, 200);
    const stored = await User.findById(user._id);
    assert.equal(stored.isVerified, true);
    assert.equal(stored.addresses.length, 0);
    assert.equal(stored.phone, undefined);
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
  const login = (email, password, ip) => api(app, undefined, ip).post('/api/auth/login').send({ email, password });

  it("one attacking address is stopped by its own limit and never locks the owner out", async () => {
    const { user } = await createUser();
    const statuses = [];
    for (let i = 0; i < 25; i++) statuses.push((await login(user.email, `wrong-${i}-password`, '203.0.113.7')).status);
    assert.equal(statuses.filter((s) => s === 401).length, 10);
    assert.equal(statuses.filter((s) => s === 429).length, 15);
    assert.equal((await login(user.email, 'Kesar-Jhumka-26', '198.51.100.20')).status, 200);
  });

  it('pauses password sign-in after many failures from many addresses, identically for a registered and an unknown email', async () => {
    const { user } = await createUser();
    const ghost = 'nobody-registered@example.com';
    for (const email of [user.email, ghost]) {
      for (let i = 0; i < ACCOUNT_FAILURE_LIMIT; i++) assert.equal((await login(email, `wrong-${i}-password`)).status, 401);
    }
    let checks = 0;
    const original = User.prototype.matchPassword;
    User.prototype.matchPassword = function (entered) {
      checks += 1;
      return original.call(this, entered);
    };
    let known;
    let unknown;
    try {
      known = await login(user.email, 'Kesar-Jhumka-26');
      unknown = await login(ghost, 'Kesar-Jhumka-26');
    } finally {
      User.prototype.matchPassword = original;
    }
    assert.equal(known.status, 429);
    assert.equal(unknown.status, 429);
    assert.deepEqual(known.body, unknown.body);
    assert.equal(known.body.message, PAUSED_MESSAGE);
    assert.equal(checks, 0, 'answered before any lookup, so timing cannot tell the two apart');
  });

  it('reserves attempts as they arrive: parallel guesses cannot pass the per-email limit', async () => {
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
        Array.from({ length: ACCOUNT_FAILURE_LIMIT + 15 }, (_, i) => login(user.email, `wrong-${i}-password`))
      );
    } finally {
      User.prototype.matchPassword = original;
    }
    assert.ok(checks <= ACCOUNT_FAILURE_LIMIT, `${checks} password checks`);
    assert.equal(results.filter((r) => r.status === 429).length, results.length - checks);
  });

  it('during an attack the owner signs in with their password and an emailed one-time code', async () => {
    const { user } = await createUser();
    for (let i = 0; i < ACCOUNT_FAILURE_LIMIT; i++) await login(user.email, `wrong-${i}-password`);
    assert.equal((await login(user.email, 'Kesar-Jhumka-26')).status, 429, 'the password alone is paused');

    const transporter = require('../src/config/email');
    const sent = [];
    const stubbed = transporter.sendMail;
    transporter.sendMail = async (mail) => {
      sent.push(mail);
      return { messageId: 'captured' };
    };
    try {
      const asked = await api(app).post('/api/auth/login-code').send({ email: user.email });
      const askedGhost = await api(app).post('/api/auth/login-code').send({ email: 'ghost-user@example.com' });
      assert.equal(asked.status, 200);
      assert.deepEqual(asked.body, askedGhost.body, 'the answer reveals no account');
      await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
      transporter.sendMail = stubbed;
    }
    assert.equal(sent.length, 1);
    const code = /(\d{6})/.exec(sent[0].html)[1];

    const withCode = (password, c) => api(app).post('/api/auth/login').send({ email: user.email, password, code: c });
    assert.equal((await withCode('wrong-password-x', code)).status, 401, 'the code alone is not enough');
    const ok = await withCode('Kesar-Jhumka-26', code);
    assert.equal(ok.status, 200);
    const stored = await User.findById(user._id).select('+loginCodeHash');
    assert.equal(stored.loginCodeHash, undefined, 'a code works once');
    // Signing in with the code lifted the pause
    assert.equal((await login(user.email, 'Kesar-Jhumka-26')).status, 200);
  });

  it('a wrong password with the right code spends no try and answers like any failure', async () => {
    const { user } = await createUser();
    for (let i = 0; i < ACCOUNT_FAILURE_LIMIT; i++) await login(user.email, `wrong-${i}-password`);
    await User.updateOne(
      { _id: user._id },
      { loginCodeHash: hashToken(`${user._id}:654321`), loginCodeExpires: new Date(Date.now() + 60_000), loginCodeAttempts: 0 }
    );
    const wrongPassword = await api(app).post('/api/auth/login').send({ email: user.email, password: 'not-my-password', code: '654321' });
    const wrongCode = await api(app).post('/api/auth/login').send({ email: user.email, password: 'Kesar-Jhumka-26', code: '000000' });
    assert.equal(wrongPassword.status, 401);
    assert.deepEqual(wrongPassword.body, wrongCode.body);
    assert.equal((await User.findById(user._id).select('+loginCodeAttempts')).loginCodeAttempts, 0, 'neither failure spent a try of the code');
    assert.equal((await api(app).post('/api/auth/login').send({ email: user.email, password: 'Kesar-Jhumka-26', code: '654321' })).status, 200);
  });

  it('asking for a new code does not cancel an unexpired code with tries left', async () => {
    const { user } = await createUser();
    await User.updateOne(
      { _id: user._id },
      { loginCodeHash: hashToken(`${user._id}:111222`), loginCodeExpires: new Date(Date.now() + 60_000), loginCodeAttempts: 2 }
    );
    assert.equal((await api(app).post('/api/auth/login-code').send({ email: user.email })).status, 200);
    const stored = await User.findById(user._id).select('+loginCodeHash +loginCodeAttempts');
    assert.equal(stored.loginCodeHash, hashToken(`${user._id}:111222`));
    assert.equal(stored.loginCodeAttempts, 2);
  });

  it("caps wrong codes during a pause without touching the owner's code: 20 junk attempts, then the owner signs in", async () => {
    const { user } = await createUser();
    for (let i = 0; i < ACCOUNT_FAILURE_LIMIT; i++) await login(user.email, `wrong-${i}-password`);
    await User.updateOne(
      { _id: user._id },
      { loginCodeHash: hashToken(`${user._id}:777888`), loginCodeExpires: new Date(Date.now() + 60_000), loginCodeAttempts: 0 }
    );
    const junk = [];
    for (let i = 0; i < 20; i++) {
      junk.push((await api(app).post('/api/auth/login').send({ email: user.email, password: `guess-${i}-password`, code: `12312${i % 10}` })).status);
    }
    assert.deepEqual(junk.slice(0, PAUSED_CODE_ATTEMPT_LIMIT), Array(PAUSED_CODE_ATTEMPT_LIMIT).fill(401));
    assert.ok(junk.slice(PAUSED_CODE_ATTEMPT_LIMIT).every((s) => s === 429), 'wrong codes past the cap get the pause answer');
    assert.equal((await User.findById(user._id).select('+loginCodeAttempts')).loginCodeAttempts, 0, "no try of the owner's code was spent");
    const owner = await api(app).post('/api/auth/login').send({ email: user.email, password: 'Kesar-Jhumka-26', code: '777888' });
    assert.equal(owner.status, 200);
  });

  it('a code with its tries used up, or expired, no longer works', async () => {
    const { user } = await createUser();
    for (let i = 0; i < ACCOUNT_FAILURE_LIMIT; i++) await login(user.email, `wrong-${i}-password`);
    const withCode = (overrides) =>
      User.updateOne(
        { _id: user._id },
        { loginCodeHash: hashToken(`${user._id}:123456`), loginCodeExpires: new Date(Date.now() + 60_000), loginCodeAttempts: 0, ...overrides }
      );
    const attempt = () => api(app).post('/api/auth/login').send({ email: user.email, password: 'Kesar-Jhumka-26', code: '123456' });
    await withCode({ loginCodeAttempts: 5 });
    assert.equal((await attempt()).status, 401, 'tries used up');
    await withCode({ loginCodeExpires: new Date(Date.now() - 1000) });
    assert.equal((await attempt()).status, 401, 'expired');
    await withCode({});
    assert.equal((await attempt()).status, 200, 'a live code works');
  });

  it('the owner gets back in at once with a password reset, which lifts the pause', async () => {
    const { user } = await createUser();
    for (let i = 0; i < ACCOUNT_FAILURE_LIMIT; i++) await login(user.email, `wrong-${i}-password`);
    assert.equal((await login(user.email, 'Kesar-Jhumka-26')).status, 429);
    await User.updateOne({ _id: user._id }, { resetPasswordToken: hashToken('reset-1'), resetPasswordExpires: Date.now() + 60_000, resetPasswordEmail: user.email });
    assert.equal((await api(app).post('/api/auth/reset-password').send({ token: 'reset-1', newPassword: 'Mehendi-Green-77' })).status, 200);
    assert.equal((await login(user.email, 'Mehendi-Green-77')).status, 200);
  });

  it('a successful login before the pause clears the count', async () => {
    const { user } = await createUser();
    for (let i = 0; i < ACCOUNT_FAILURE_LIMIT - 1; i++) await login(user.email, `wrong-${i}-password`);
    assert.equal((await login(user.email, 'Kesar-Jhumka-26')).status, 200);
    for (let i = 0; i < ACCOUNT_FAILURE_LIMIT - 1; i++) assert.equal((await login(user.email, `wrong-${i}-password`)).status, 401);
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
