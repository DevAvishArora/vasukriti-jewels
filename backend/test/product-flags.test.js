const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, stopTestApp, resetDb, api, createProduct } = require('./helpers/setup');

let app;

before(async () => {
  app = await startTestApp();
});
after(stopTestApp);
beforeEach(resetDb);

describe('GET /products merchandising flags', () => {
  it('?isTrending=true lists only the products the admin flagged as trending', async () => {
    const trending = await createProduct({ name: 'Trending Bangle', isTrending: true });
    await createProduct({ name: 'Plain Ring' });
    const res = await api(app).get('/api/products?isTrending=true');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.products.map((p) => p.name), [trending.name]);
    assert.equal(res.body.data.pagination.totalProducts, 1);
  });

  it('applies isFeatured and isNewArrival the same way', async () => {
    await createProduct({ name: 'Featured Necklace', isFeatured: true });
    await createProduct({ name: 'New Earring', isNewArrival: true });
    assert.deepEqual((await api(app).get('/api/products?isFeatured=true')).body.data.products.map((p) => p.name), ['Featured Necklace']);
    assert.deepEqual((await api(app).get('/api/products?isNewArrival=true')).body.data.products.map((p) => p.name), ['New Earring']);
  });

  it('ignores any value other than the literal "true"', async () => {
    await createProduct({ name: 'One' });
    await createProduct({ name: 'Two', isTrending: true });
    for (const value of ['false', '1', 'yes', '{"$ne":null}']) {
      const res = await api(app).get(`/api/products?isTrending=${encodeURIComponent(value)}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.data.products.length, 2, value);
    }
  });
});
