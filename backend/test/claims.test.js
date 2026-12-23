const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, stopTestApp, resetDb, api } = require('./helpers/setup');

const Settings = require('../src/models/Settings');

let app;

before(async () => {
  app = await startTestApp();
});
after(stopTestApp);
beforeEach(resetDb);

// Owner decision: no unverified years-in-business, rating or hallmark/certification claims
const UNVERIFIED = /decade|since \d{4}|years of|hallmark|BIS|certif|4\.9|2,500/i;

describe('CMS fallback copy carries no unverified claims', () => {
  it('brand story without a Settings document', async () => {
    const res = await api(app).get('/api/cms/brand-story');
    assert.equal(res.status, 200);
    assert.doesNotMatch(JSON.stringify(res.body.data), UNVERIFIED);
  });

  it('brand story from a default Settings document', async () => {
    await Settings.create({});
    const res = await api(app).get('/api/cms/brand-story');
    assert.equal(res.status, 200);
    assert.doesNotMatch(JSON.stringify(res.body.data), UNVERIFIED);
  });
});
