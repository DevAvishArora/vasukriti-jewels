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

  it('GET /settings does not send stored gateway and mail secrets to the browser, only whether each is set', async () => {
    await Settings.create({
      paymentGateways: { razorpay: { enabled: true, keyId: 'rzp_test_public', keySecret: DUMMY_SECRET } },
      email: { smtp: { host: 'smtp.example.com', password: DUMMY_SECRET } },
    });
    const res = await api(app, admin.token).get('/api/settings');
    assert.equal(res.status, 200);
    assert.ok(!JSON.stringify(res.body).includes(DUMMY_SECRET));
    assert.equal(res.body.data.paymentGateways.razorpay.keyId, 'rzp_test_public', 'public ids are still shown');
    assert.equal(res.body.data.paymentGateways.razorpay.keySecretSet, true);
    assert.equal(res.body.data.paymentGateways.stripe.secretKeySet, false);
    assert.equal(res.body.data.email.smtp.passwordSet, true);
    assert.equal(res.body.data.email.smtp.password, undefined);
  });

  it('a save that leaves a secret empty keeps it, a new value replaces it, and no answer contains it', async () => {
    await seedSecrets();
    // The form sends back what it loaded (no secret, a Set flag) with other changes
    const loaded = (await api(app, admin.token).get('/api/settings')).body.data;
    loaded.paymentGateways.razorpay.enabled = false;
    const put = await api(app, admin.token).put('/api/settings').send(loaded);
    assert.equal(put.status, 200);
    assert.ok(!JSON.stringify(put.body).includes(DUMMY_SECRET));
    let stored = await Settings.findOne().lean();
    assert.equal(stored.paymentGateways.razorpay.keySecret, DUMMY_SECRET, 'kept');
    assert.equal(stored.paymentGateways.razorpay.enabled, false);
    assert.equal(stored.paymentGateways.razorpay.keySecretSet, undefined, 'the flag is never stored');

    const blank = await api(app, admin.token)
      .patch('/api/settings/paymentGateways')
      .send({ ...loaded.paymentGateways, razorpay: { enabled: true, keyId: 'rzp_test_public', keySecret: '' } });
    assert.equal(blank.status, 200);
    assert.ok(!JSON.stringify(blank.body).includes(DUMMY_SECRET));
    stored = await Settings.findOne().lean();
    assert.equal(stored.paymentGateways.razorpay.keySecret, DUMMY_SECRET, 'blank keeps it');
    assert.equal(stored.paymentGateways.stripe.secretKey, DUMMY_SECRET, 'a secret in a sibling gateway is kept too');

    const replaced = await api(app, admin.token)
      .patch('/api/settings/paymentGateways')
      .send({ razorpay: { enabled: true, keySecret: 'dummy-replacement-value' } });
    assert.equal(replaced.status, 200);
    assert.ok(!JSON.stringify(replaced.body).includes('dummy-replacement-value'));
    assert.equal((await Settings.findOne().lean()).paymentGateways.razorpay.keySecret, 'dummy-replacement-value');

    const reset = await api(app, admin.token).post('/api/settings/reset');
    assert.equal(reset.body.data.paymentGateways.razorpay.keySecretSet, false);
  });
});
