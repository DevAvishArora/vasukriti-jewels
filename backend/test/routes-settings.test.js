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

/**
 * A settings document as an older admin page left it, with credential fields the schema no longer
 * has. Inserted through the raw collection, as mongoose would drop the unknown paths.
 */
const seedOldSecrets = async () => {
  await Settings.create({});
  await Settings.collection.updateOne(
    {},
    {
      $set: {
        'paymentGateways.razorpay': { enabled: true, keyId: 'rzp_test_public', keySecret: DUMMY_SECRET },
        'paymentGateways.stripe': { enabled: false, publishableKey: 'pk_test', secretKey: DUMMY_SECRET },
        email: { enabled: true, smtp: { host: 'smtp.example.com', user: 'mailer', password: DUMMY_SECRET }, sendgrid: { apiKey: DUMMY_SECRET } },
      },
    }
  );
};

describe('public settings', () => {
  it('serves what the storefront needs and nothing about payment or mail keys', async () => {
    await seedOldSecrets();
    const res = await api(app).get('/api/settings/public');
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.body.data.paymentGateways), ['cod']);
    assert.equal(typeof res.body.data.paymentGateways.cod.enabled, 'boolean');
    assert.equal(typeof res.body.data.shipping.freeShippingThreshold, 'number');
    assert.ok(!JSON.stringify(res.body).includes(DUMMY_SECRET));
    assert.ok(!JSON.stringify(res.body).includes('rzp_test_public'));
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

  it('the Settings model has no credential fields at all', () => {
    for (const path of [
      'paymentGateways.razorpay',
      'paymentGateways.razorpay.keySecret',
      'paymentGateways.razorpay.keyId',
      'paymentGateways.razorpay.enabled',
      'paymentGateways.stripe.secretKey',
      'email',
      'email.smtp.password',
      'email.smtp.user',
      'email.sendgrid.apiKey',
      'email.mailgun.apiKey',
    ]) {
      assert.equal(Settings.schema.path(path), undefined, path);
      assert.equal(Settings.schema.pathType(path), 'adhocOrUndefined', path);
    }
  });

  it('GET /settings never sends a credential left in the database, nor any field for one; only whether the server has each key', async () => {
    await seedOldSecrets();
    const res = await api(app, admin.token).get('/api/settings');
    assert.equal(res.status, 200);
    const body = JSON.stringify(res.body);
    assert.ok(!body.includes(DUMMY_SECRET));
    assert.ok(!body.includes('rzp_test_public'));
    assert.ok(!body.includes(process.env.RAZORPAY_KEY_SECRET) && !body.includes(process.env.RAZORPAY_KEY_ID));
    assert.deepEqual(Object.keys(res.body.data.paymentGateways), ['cod']);
    assert.equal(res.body.data.email, undefined);
    assert.ok(!/keySecret|secretKey|password|apiKey|smtp/i.test(body), 'no credential field names');
    // The status comes from the environment: the test setup sets dummy Razorpay and mail keys
    assert.deepEqual(res.body.data.serverKeys, { razorpay: true, razorpayWebhook: true, email: true, googleSignIn: false, shiprocket: false, shiprocketWebhook: false });
  });

  it('PUT and PATCH store no credential, whatever the body holds, and the email section is gone', async () => {
    await Settings.create({});
    const put = await api(app, admin.token)
      .put('/api/settings')
      .send({
        siteName: 'Vasukriti',
        paymentGateways: { cod: { enabled: true }, razorpay: { enabled: true, keySecret: DUMMY_SECRET } },
        email: { smtp: { password: DUMMY_SECRET } },
      });
    assert.equal(put.status, 200);
    assert.ok(!JSON.stringify(put.body).includes(DUMMY_SECRET));

    const patch = await api(app, admin.token)
      .patch('/api/settings/paymentGateways')
      .send({ cod: { enabled: false }, stripe: { secretKey: DUMMY_SECRET } });
    assert.equal(patch.status, 200);
    assert.equal(patch.body.data.paymentGateways.cod.enabled, false);
    assert.equal((await api(app, admin.token).patch('/api/settings/email').send({ smtp: { password: DUMMY_SECRET } })).status, 400);

    const raw = await Settings.collection.findOne({});
    assert.ok(!JSON.stringify(raw).includes(DUMMY_SECRET));
    assert.equal(raw.email, undefined);
    assert.deepEqual(Object.keys(raw.paymentGateways), ['cod']);
  });
});

describe('removing credentials an older Settings page stored', () => {
  const { removeStoredSettingsSecrets } = require('../src/utils/settingsSecrets');
  const { run } = require('../scripts/remove-settings-secrets');
  const mongoose = require('mongoose');

  it('unsets the old sections once, keeps every other setting, and is safe to run again', async () => {
    await seedOldSecrets();
    await Settings.updateOne({}, { $set: { contactPhone: '+91 98765 43210', 'paymentGateways.cod.enabled': false } });

    const first = await removeStoredSettingsSecrets(Settings.collection);
    assert.equal(first.modified, 1);
    assert.deepEqual(first.sections, ['paymentGateways.razorpay', 'paymentGateways.stripe', 'email']);
    const raw = await Settings.collection.findOne({});
    assert.ok(!JSON.stringify(raw).includes(DUMMY_SECRET));
    assert.equal(raw.email, undefined);
    assert.equal(raw.paymentGateways.cod.enabled, false, 'COD settings kept');
    assert.equal(raw.contactPhone, '+91 98765 43210', 'other settings kept');

    assert.deepEqual(await removeStoredSettingsSecrets(Settings.collection), { modified: 0, sections: [] });
  });

  it('the script refuses the wrong database, changes nothing without --apply, and never prints a value', async () => {
    await seedOldSecrets();
    const lines = [];
    const print = (line) => lines.push(line);
    const dbName = mongoose.connection.db.databaseName;

    await assert.rejects(run(mongoose.connection, ['--apply'], print), /confirm-db/);
    await assert.rejects(run(mongoose.connection, ['--confirm-db=other', '--apply'], print), /confirm-db/);

    const dry = await run(mongoose.connection, [`--confirm-db=${dbName}`], print);
    assert.equal(dry.applied, false);
    assert.ok(JSON.stringify(await Settings.collection.findOne({})).includes(DUMMY_SECRET), 'a dry run changes nothing');

    const applied = await run(mongoose.connection, [`--confirm-db=${dbName}`, '--apply'], print);
    assert.equal(applied.modified, 1);
    assert.ok(!JSON.stringify(await Settings.collection.findOne({})).includes(DUMMY_SECRET));
    assert.equal((await run(mongoose.connection, [`--confirm-db=${dbName}`, '--apply'], print)).modified, 0);
    assert.ok(lines.length >= 3);
    assert.ok(!lines.join('\n').includes(DUMMY_SECRET), 'no value is printed');
  });
});
