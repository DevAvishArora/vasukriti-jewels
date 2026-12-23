const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, stopTestApp, resetDb, api, createUser } = require('./helpers/setup');

let app;

before(async () => {
  app = await startTestApp();
});
after(stopTestApp);
beforeEach(resetDb);

describe('GET /auth/me', () => {
  it('includes when the account was created, for the profile page "Member since"', async () => {
    const { user, token } = await createUser();
    const res = await api(app, token).get('/api/auth/me');
    assert.equal(res.status, 200);
    assert.equal(new Date(res.body.data.user.createdAt).toISOString(), user.createdAt.toISOString());
  });

  it('never includes the password or token fields', async () => {
    const { token } = await createUser();
    const res = await api(app, token).get('/api/auth/me');
    const keys = Object.keys(res.body.data.user);
    for (const secret of ['password', 'refreshToken', 'resetPasswordToken', 'verificationToken']) {
      assert.ok(!keys.includes(secret), `${secret} is in /auth/me`);
    }
  });
});
