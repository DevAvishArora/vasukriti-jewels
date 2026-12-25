const { describe, it, before, after, beforeEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const {
  startTestApp,
  stopTestApp,
  resetDb,
  api,
  nextIp,
  createUser,
  createProduct,
} = require('./helpers/setup');

const Product = require('../src/models/Product');

let app;

before(async () => {
  app = await startTestApp();
});
after(stopTestApp);
beforeEach(resetDb);

/** Runs fn with NODE_ENV set to env, then restores it. */
const withNodeEnv = async (env, fn) => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = env;
  try {
    return await fn();
  } finally {
    process.env.NODE_ENV = previous;
  }
};

describe('BE-06 client errors are 4xx, not 500', () => {
  it('answers 400 for malformed JSON', async () => {
    const res = await api(app)
      .post('/api/auth/refresh-token')
      .set('Content-Type', 'application/json')
      .send('{"refreshToken":');
    assert.equal(res.status, 400);
    assert.equal(res.body.message, 'Malformed JSON in request body');
  });

  it('never logs a piece of a body that failed to parse (it can be a password)', async () => {
    const Transport = require('winston-transport');
    const logger = require('../src/utils/logger');
    const lines = [];
    const capture = new (class extends Transport {
      log(info, done) {
        lines.push(JSON.stringify(info));
        done();
      }
    })({ level: 'silly' });
    const level = logger.level;
    logger.level = 'silly';
    logger.add(capture);
    try {
      const res = await api(app)
        .post('/api/auth/login')
        .set('Content-Type', 'application/json')
        .send('{"email":"a@b.co","password":"Sup3rSecretPw!"');
      assert.equal(res.status, 400);
    } finally {
      logger.remove(capture);
      logger.level = level;
    }
    assert.ok(lines.some((line) => line.includes('Malformed JSON')), 'the error handler logged the refusal');
    for (const line of lines) assert.ok(!line.includes('Sup3rSecretPw'), `the body leaked into a log: ${line}`);
  });

  it('answers 413 for an oversized body', async () => {
    const res = await api(app)
      .post('/api/auth/refresh-token')
      .send({ refreshToken: 'x'.repeat(200 * 1024) });
    assert.equal(res.status, 413);
  });

  it('answers 401 for a garbage refresh token', async () => {
    const res = await api(app).post('/api/auth/refresh-token').send({ refreshToken: 'garbage' });
    assert.equal(res.status, 401);
    assert.equal(res.body.success, false);
  });

  it('answers 400 for malformed ObjectIds', async () => {
    const reviews = await api(app).get('/api/reviews/product/not-an-id');
    assert.equal(reviews.status, 400);
  });

  it('matches regex characters in search literally', async () => {
    await createProduct({ name: 'Ring (gold)' });

    const search = await api(app).get('/api/products').query({ search: '(' });
    const auto = await api(app).get('/api/products/search/autocomplete').query({ q: '((' });
    const redos = await api(app).get('/api/products').query({ search: '(a+)+$' });

    assert.equal(search.status, 200);
    assert.equal(search.body.data.products.length, 1);
    assert.equal(auto.status, 200);
    assert.equal(redos.status, 200);
    assert.equal(redos.body.data.products.length, 0);
  });

  it('clamps page and limit (BE-33)', async () => {
    await createProduct();
    const negative = await api(app).get('/api/products').query({ page: -1, limit: 2 });
    const huge = await api(app).get('/api/products').query({ limit: 100000 });

    assert.equal(negative.status, 200);
    assert.equal(negative.body.data.pagination.currentPage, 1);
    assert.equal(huge.status, 200);
    assert.equal(huge.body.data.pagination.limit, 100);
  });

  it('never sends a stack outside development, and hides unexpected 500 details', async () => {
    const malformed = () =>
      api(app).post('/api/auth/refresh-token').set('Content-Type', 'application/json').send('{');

    const staging = await withNodeEnv('staging', malformed);
    const development = await withNodeEnv('development', malformed);
    assert.equal(staging.body.stack, undefined);
    assert.equal(typeof development.body.stack, 'string');

    const findMock = mock.method(Product, 'find', () => {
      throw new Error('driver detail /opt/render/project/src/backend');
    });
    try {
      const res = await withNodeEnv('staging', () => api(app).get('/api/products'));
      assert.equal(res.status, 500);
      assert.equal(res.body.stack, undefined);
      assert.doesNotMatch(res.body.message, /opt\/render/);
    } finally {
      findMock.mock.restore();
    }
  });

  it('answers 404 JSON for an unknown route', async () => {
    const res = await api(app).get('/api/nothing-here');
    assert.equal(res.status, 404);
    assert.equal(res.body.success, false);
  });
});

describe('BE-02 validation', () => {
  it('answers 400 with field errors for an incomplete address', async () => {
    const { token } = await createUser();
    const res = await api(app, token).post('/api/addresses').send({ fullName: 'QA A' });

    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
    const fields = res.body.errors.map((error) => error.field);
    for (const field of ['phone', 'addressLine1', 'city', 'state', 'pincode']) {
      assert.ok(fields.includes(field), `missing error for ${field}`);
    }
  });
});

describe('BE-07 product filters', () => {
  it('filters by several categories (ids or slugs) and reports the total', async () => {
    const { createCategory } = require('./helpers/setup');
    const rings = await createCategory({ name: 'Rings' });
    const earrings = await createCategory({ name: 'Earrings' });
    const necklaces = await createCategory({ name: 'Necklaces' });
    await createProduct({ category: rings._id });
    await createProduct({ category: earrings._id });
    await createProduct({ category: necklaces._id });

    const byIds = await api(app).get('/api/products').query({ category: `${rings._id},${earrings._id}` });
    const bySlug = await api(app).get('/api/products').query({ category: 'necklaces' });
    const unknown = await api(app).get('/api/products').query({ category: 'no-such-category' });

    assert.equal(byIds.status, 200);
    assert.equal(byIds.body.data.products.length, 2);
    assert.equal(byIds.body.data.pagination.total, 2);
    assert.equal(byIds.body.data.pagination.totalProducts, 2);
    assert.equal(bySlug.body.data.products.length, 1);
    assert.equal(unknown.status, 200);
    assert.equal(unknown.body.data.products.length, 0);
  });
});

describe('BE-15 and BE-32 admin views and caching', () => {
  it('shows inactive products only to admins who ask, and 404s them for shoppers', async () => {
    const admin = await createUser({ role: 'admin' });
    const customer = await createUser();
    const hidden = await createProduct({ isActive: false });
    await createProduct();

    const anonymous = await api(app).get('/api/products').query({ includeInactive: 'true' });
    const asCustomer = await api(app, customer.token).get('/api/products').query({ includeInactive: 'true' });
    const asAdmin = await api(app, admin.token).get('/api/products').query({ includeInactive: 'true' });
    assert.equal(anonymous.body.data.products.length, 1);
    assert.equal(asCustomer.body.data.products.length, 1);
    assert.equal(asAdmin.body.data.products.length, 2);

    const shopper = await api(app).get(`/api/products/${hidden.slug}`);
    const adminView = await api(app, admin.token).get(`/api/products/${hidden._id}`);
    assert.equal(shopper.status, 404);
    assert.equal(adminView.status, 200);
  });

  it('shows an admin edit to shoppers at once instead of serving the cached list', async () => {
    const admin = await createUser({ role: 'admin' });
    const product = await createProduct({ name: 'Old Name' });

    const before = await api(app).get('/api/products');
    assert.equal(before.body.data.products[0].name, 'Old Name');

    const update = await api(app, admin.token).put(`/api/products/${product._id}`).send({ name: 'New Name' });
    assert.equal(update.status, 200);

    const after = await api(app).get('/api/products');
    assert.equal(after.body.data.products[0].name, 'New Name');
  });

  it('lists inactive categories for admins only', async () => {
    const { createCategory } = require('./helpers/setup');
    const admin = await createUser({ role: 'admin' });
    await createCategory({ name: 'Live' });
    await createCategory({ name: 'Retired', isActive: false });

    const shopper = await api(app).get('/api/categories').query({ includeInactive: 'true' });
    const asAdmin = await api(app, admin.token).get('/api/categories').query({ includeInactive: 'true' });

    assert.equal(shopper.body.data.categories.length, 1);
    assert.equal(asAdmin.body.data.categories.length, 2);
  });
});

describe('BE-09 rate limits', () => {
  it('limits logins per account with a JSON 429', async () => {
    const ip = nextIp();
    const attempt = () =>
      api(app, null, ip).post('/api/auth/login').send({ email: 'victim@example.com', password: 'wrong-password' });

    for (let i = 0; i < 10; i++) {
      const res = await attempt();
      assert.equal(res.status, 401);
    }
    const blocked = await attempt();
    assert.equal(blocked.status, 429);
    assert.deepEqual(Object.keys(blocked.body).sort(), ['message', 'success']);
    assert.equal(blocked.body.success, false);

    // Another account from the same address is still allowed
    const other = await api(app, null, ip)
      .post('/api/auth/login')
      .send({ email: 'someone-else@example.com', password: 'wrong-password' });
    assert.equal(other.status, 401);
  });

  it('counts malformed bodies against the register limit', async () => {
    const ip = nextIp();
    for (let i = 0; i < 5; i++) {
      const res = await api(app, null, ip)
        .post('/api/auth/register')
        .set('Content-Type', 'application/json')
        .send('{');
      assert.equal(res.status, 400);
    }
    const blocked = await api(app, null, ip)
      .post('/api/auth/register')
      .send({ fullName: 'Late Comer', email: 'late@example.com', password: 'Kesar-Jhumka-26' });
    assert.equal(blocked.status, 429);
  });
});
