/**
 * Store settings: public read, admin read/update/section update/reset. Admin only (staff refused).
 * Contact-detail validation on PUT is in contact-settings.test.js.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, stopTestApp, resetDb, api, createUser } = require('./helpers/setup');

const Settings = require('../src/models/Settings');

let app;
let admin;
let staff;

// Dummy values only: these tests check where secret fields go, never real credentials
const DUMMY_SECRET = 'dummy-not-a-real-secret';

before(async () => {
  app = await startTestApp();
  await resetDb();
  admin = await createUser({ role: 'admin' });
  staff = await createUser({ role: 'staff' });
});
after(stopTestApp);
beforeEach(() => resetDb({ keep: ['users'] }));

const seedSecrets = () =>
  Settings.create({
    paymentGateways: {
      razorpay: { enabled: true, keyId: 'rzp_test_public', keySecret: DUMMY_SECRET },
      stripe: { enabled: false, publishableKey: 'pk_test', secretKey: DUMMY_SECRET },
    },
    email: { password: DUMMY_SECRET },
  });

describe('public settings', () => {
  it('serves what the storefront needs and no secret', async () => {
    await seedSecrets();
    const res = await api(app).get('/api/settings/public');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.paymentGateways.razorpay.keyId, 'rzp_test_public');
    assert.equal(typeof res.body.data.paymentGateways.cod.enabled, 'boolean');
    assert.equal(typeof res.body.data.shipping.freeShippingThreshold, 'number');
    assert.ok(!JSON.stringify(res.body).includes(DUMMY_SECRET));
    assert.equal(res.body.data.email, undefined);
  });
});

describe('admin settings', () => {
  it('reads, updates, updates one section and resets the settings', async () => {
    const read = await api(app, admin.token).get('/api/settings');
    assert.equal(read.status, 200);

    const put = await api(app, admin.token).put('/api/settings').send({ siteName: 'Vasukriti', contactPhone: '+91 98765 43210' });
    assert.equal(put.status, 200);
    assert.equal(put.body.data.contactPhone, '+91 98765 43210');

    const cod = await api(app, admin.token)
      .patch('/api/settings/paymentGateways')
      .send({ cod: { enabled: false, minOrderAmount: 0, maxOrderAmount: 50000 }, razorpay: { enabled: true } });
    assert.equal(cod.status, 200);
    assert.equal((await api(app).get('/api/settings/public')).body.data.paymentGateways.cod.enabled, false, 'COD is switchable');

    const social = await api(app, admin.token).patch('/api/settings/socialMedia').send({ instagram: 'https://instagram.com/vasukriti' });
    assert.equal(social.status, 200);
    assert.equal(social.body.data.socialMedia.instagram, 'https://instagram.com/vasukriti');

    const reset = await api(app, admin.token).post('/api/settings/reset');
    assert.equal(reset.status, 200);
    assert.equal(await Settings.countDocuments(), 1);
    assert.equal((await api(app).get('/api/settings/public')).body.data.contactPhone, '');
  });

  it('refuses an unknown section with 400', async () => {
    assert.equal((await api(app, admin.token).patch('/api/settings/secrets').send({ a: 1 })).status, 400);
  });

  it('PATCH /settings/socialMedia refuses links that are not http(s), like PUT does', async () => {
    for (const link of ['javascript:alert(1)', 'instagram.com/x', 'data:text/html,hi']) {
      const res = await api(app, admin.token).patch('/api/settings/socialMedia').send({ instagram: link });
      assert.equal(res.status, 400, link);
    }
    const stored = await Settings.findOne().lean();
    assert.ok(!stored || !stored.socialMedia?.instagram);
  });

  it('PATCH /settings/address refuses non-text address fields', async () => {
    const res = await api(app, admin.token).patch('/api/settings/address').send({ city: { $gt: '' } });
    assert.equal(res.status, 400);
  });

  it('staff can neither read nor change settings', async () => {
    assert.equal((await api(app, staff.token).get('/api/settings')).status, 403);
    assert.equal((await api(app, staff.token).put('/api/settings').send({ siteName: 'X' })).status, 403);
    assert.equal((await api(app, staff.token).post('/api/settings/reset')).status, 403);
  });

  it(
    'GET /settings does not send stored gateway and mail secrets to the browser',
    { todo: 'owner/Tech decision: masking needs the settings form to keep a secret it is not shown' },
    async () => {
      await seedSecrets();
      const res = await api(app, admin.token).get('/api/settings');
      assert.ok(!JSON.stringify(res.body).includes(DUMMY_SECRET));
    }
  );
});
