const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startTestApp, stopTestApp, resetDb, api, createUser } = require('./helpers/setup');

const Settings = require('../src/models/Settings');
const templates = require('../src/utils/emailTemplates');

let app;

before(async () => {
  app = await startTestApp();
});
after(stopTestApp);
beforeEach(resetDb);

const CONTACT = {
  siteName: 'Vasukriti Jewels',
  contactEmail: 'hello@shop.example',
  contactPhone: '+91 22 4000 1234',
  address: { street: '1 Test Road', city: 'Testville', state: 'Test State', zipCode: '110001', country: 'India' },
  socialMedia: { instagram: 'https://instagram.com/shop.example', facebook: '', twitter: '', youtube: '', pinterest: '' },
};

describe('Settings defaults carry no placeholder contact details', () => {
  it('a new Settings document is named Vasukriti Jewels with every contact field empty', async () => {
    const settings = (await Settings.create({})).toObject();
    assert.equal(settings.siteName, 'Vasukriti Jewels');
    assert.equal(settings.contactEmail, '');
    assert.equal(settings.contactPhone, '');
    assert.deepEqual(
      { ...settings.address },
      { street: '', city: '', state: '', zipCode: '', country: '' }
    );
    assert.deepEqual(
      { ...settings.socialMedia },
      { facebook: '', instagram: '', twitter: '', youtube: '', pinterest: '' }
    );
  });
});

describe('GET /settings/public exposes the contact details', () => {
  it('returns empty contact fields from the defaults, never a placeholder', async () => {
    const res = await api(app).get('/api/settings/public');
    assert.equal(res.status, 200);
    const data = res.body.data;
    assert.equal(data.siteName, 'Vasukriti Jewels');
    assert.equal(data.contactEmail, '');
    assert.equal(data.contactPhone, '');
    assert.equal(data.address.street, '');
    assert.equal(data.socialMedia.instagram, '');
    assert.doesNotMatch(JSON.stringify(data), /98765|1234 567|@vasukritijewels|@example/);
  });

  it('shows what an admin saved with PUT /settings, and an emptied phone stays empty', async () => {
    const { token } = await createUser({ role: 'admin' });
    const saved = await api(app, token).put('/api/settings').send(CONTACT);
    assert.equal(saved.status, 200, JSON.stringify(saved.body));

    let data = (await api(app).get('/api/settings/public')).body.data;
    assert.equal(data.siteName, CONTACT.siteName);
    assert.equal(data.contactEmail, CONTACT.contactEmail);
    assert.equal(data.contactPhone, CONTACT.contactPhone);
    assert.equal(data.address.city, 'Testville');
    assert.equal(data.socialMedia.instagram, CONTACT.socialMedia.instagram);

    const cleared = await api(app, token).put('/api/settings').send({ contactPhone: '' });
    assert.equal(cleared.status, 200, JSON.stringify(cleared.body));
    data = (await api(app).get('/api/settings/public')).body.data;
    assert.equal(data.contactPhone, '');
    assert.equal(data.contactEmail, CONTACT.contactEmail);
  });
});

describe('PUT /settings validates the contact details', () => {
  const invalid = [
    ['contactEmail', { contactEmail: 'not-an-email' }],
    ['contactPhone', { contactPhone: 'call us' }],
    ['contactPhone', { contactPhone: '+91 12' }],
    ['socialMedia.instagram', { socialMedia: { instagram: 'javascript:alert(1)' } }],
    ['socialMedia.facebook', { socialMedia: { facebook: 'facebook.com/shop' } }],
    ['siteName', { siteName: '   ' }],
    ['address.city', { address: { city: 'x'.repeat(201) } }],
  ];
  for (const [field, body] of invalid) {
    it(`refuses an invalid ${field} and keeps the stored value`, async () => {
      const { token } = await createUser({ role: 'admin' });
      await api(app, token).put('/api/settings').send(CONTACT);
      const res = await api(app, token).put('/api/settings').send(body);
      assert.equal(res.status, 400);
      assert.equal(res.body.errors[0].field, field);
      const data = (await api(app).get('/api/settings/public')).body.data;
      assert.equal(data.contactEmail, CONTACT.contactEmail);
      assert.equal(data.contactPhone, CONTACT.contactPhone);
    });
  }

  it('is admin only', async () => {
    const { token } = await createUser({ role: 'customer' });
    const res = await api(app, token).put('/api/settings').send(CONTACT);
    assert.equal(res.status, 403);
  });
});

describe('emails take the contact line from Settings', () => {
  it('leaves the line out when no contact detail is set', () => {
    const html = templates.welcomeEmailTemplate('Asha', { email: '', phone: '' });
    assert.doesNotMatch(html, /Contact us/);
    assert.doesNotMatch(html, /@vasukritijewels|98765/);
  });

  it('shows the configured email and phone, escaped', () => {
    const html = templates.passwordResetTemplate('https://shop.example/reset', 'Asha', {
      email: 'hello@shop.example',
      phone: '+91 22 4000 1234',
    });
    assert.match(html, /mailto:hello@shop\.example/);
    assert.match(html, /tel:\+912240001234/);
    assert.equal(templates.contactLine({ email: '"><script>' }, '#000').includes('<script>'), false);
  });
});

// Owner decision: the shop does not offer returns or exchanges
const RETURN_PROMISE =
  /easy returns?|hassle[- ]free|return window|return period|returns? within|\d+[- ]days? return|return your purchase|returns? (are )?accepted|exchanges? (are )?available|within \d+ days of delivery/i;

describe('no backend default or fallback text promises returns', () => {
  it('the why-choose-us fallback and every template', async () => {
    const { token } = await createUser({ role: 'admin' });
    const fallback = await api(app).get('/api/why-choose-us');
    assert.doesNotMatch(JSON.stringify(fallback.body), RETURN_PROMISE);
    for (const template of ['trust', 'service', 'value']) {
      const res = await api(app, token).post('/api/why-choose-us/apply-template').send({ template });
      assert.doesNotMatch(JSON.stringify(res.body), RETURN_PROMISE, template);
    }
  });

  it('the default Settings document', async () => {
    assert.doesNotMatch(JSON.stringify(await Settings.create({})), RETURN_PROMISE);
  });

  it('no source file, seed or template script under src/', () => {
    const offenders = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.js') && RETURN_PROMISE.test(fs.readFileSync(full, 'utf8'))) {
          offenders.push(path.relative(path.join(__dirname, '..'), full));
        }
      }
    };
    walk(path.join(__dirname, '../src'));
    if (RETURN_PROMISE.test(fs.readFileSync(path.join(__dirname, '../seed.js'), 'utf8'))) offenders.push('seed.js');
    assert.deepEqual(offenders, []);
  });
});
