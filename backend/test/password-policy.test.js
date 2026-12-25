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
const { ACCOUNT_FAILURE_LIMIT, PAUSED_MESSAGE } = require('../src/middleware/loginThrottle');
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
    await User.updateOne(
      { _id: user._id },
      { verificationToken: hashToken('race-verify'), verificationTokenExpires: Date.now() + 60_000, verificationEmail: user.email }
    );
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
  const login = (email, password) => api(app).post('/api/auth/login').send({ email, password });
  const captureMail = () => {
    const transporter = require('../src/config/email');
    const sent = [];
    const stubbed = transporter.sendMail;
    transporter.sendMail = async (mail) => {
      sent.push(mail);
      return { messageId: 'captured' };
    };
    return { sent, restore: () => (transporter.sendMail = stubbed) };
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

  it("asking again during a pause does not cancel the link already in the owner's inbox", async () => {
    const { user } = await createUser();
    for (let i = 0; i < ACCOUNT_FAILURE_LIMIT; i++) await login(user.email, `wrong-${i}-password`);
    const mail = captureMail();
    try {
      await api(app).post('/api/auth/forgot-password').send({ email: user.email });
      await settle();
      const first = /token=([0-9a-f]{64})/.exec(mail.sent[0].html)[1];
      const again = await api(app).post('/api/auth/forgot-password').send({ email: user.email });
      await settle();
      assert.equal(again.status, 200);
      assert.equal(mail.sent.length, 1, 'no second link while the first is valid');
      assert.equal((await api(app).post('/api/auth/reset-password').send({ token: first, newPassword: 'Mehendi-Green-77' })).status, 200);
      assert.equal((await login(user.email, 'Mehendi-Green-77')).status, 200, 'the reset lifted the pause');
    } finally {
      mail.restore();
    }
  });

  it('takes 3 forgot-password requests an hour per address and email, with the usual answer, and never blocks another address', async () => {
    const { user } = await createUser();
    const mail = captureMail();
    const ask = (ip) => api(app, undefined, ip).post('/api/auth/forgot-password').send({ email: user.email });
    try {
      const answers = [];
      for (let i = 0; i < 5; i++) {
        // An expired link each time, so only the limit can stop a new one
        await User.updateOne({ _id: user._id }, { resetPasswordExpires: new Date(Date.now() - 1000) });
        answers.push((await ask('203.0.113.9')).body);
        await settle();
      }
      assert.equal(mail.sent.length, 3);
      for (const answer of answers) assert.deepEqual(answer, answers[0]);
      // The owner, from their own address, still gets a link
      await User.updateOne({ _id: user._id }, { resetPasswordExpires: new Date(Date.now() - 1000) });
      await ask('198.51.100.30');
      await settle();
      assert.equal(mail.sent.length, 4);
    } finally {
      mail.restore();
    }
  });

  it('a reset email that fails to send leaves no link behind, so the next request sends a working one', async () => {
    const { user } = await createUser();
    const transporter = require('../src/config/email');
    const stubbed = transporter.sendMail;
    const sent = [];
    let failNext = true;
    transporter.sendMail = async (mail) => {
      if (failNext) {
        failNext = false;
        throw new Error('SMTP down');
      }
      sent.push(mail);
      return { messageId: 'captured' };
    };
    try {
      await api(app).post('/api/auth/forgot-password').send({ email: user.email });
      await settle();
      assert.equal((await User.findById(user._id).select('+resetPasswordToken')).resetPasswordToken, undefined);
      await api(app).post('/api/auth/forgot-password').send({ email: user.email });
      await settle();
      assert.equal(sent.length, 1);
      const token = /token=([0-9a-f]{64})/.exec(sent[0].html)[1];
      assert.equal((await api(app).post('/api/auth/reset-password').send({ token, newPassword: 'Mehendi-Green-77' })).status, 200);
    } finally {
      transporter.sendMail = stubbed;
    }
  });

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
    // Any bcrypt comparison (the account's hash or the dummy one for unknown emails) is counted
    let checks = 0;
    const originalCompare = bcrypt.compare;
    bcrypt.compare = (...args) => {
      checks += 1;
      return originalCompare(...args);
    };
    let known;
    let unknown;
    try {
      known = await login(user.email, 'Kesar-Jhumka-26');
      unknown = await login(ghost, 'Kesar-Jhumka-26');
    } finally {
      bcrypt.compare = originalCompare;
    }
    assert.equal(known.status, 429);
    assert.equal(unknown.status, 429);
    assert.deepEqual(known.body, unknown.body);
    assert.equal(known.body.message, PAUSED_MESSAGE);
    assert.equal(checks, 0, 'no password comparison for either: the right password is refused too, and timing cannot tell them apart');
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
