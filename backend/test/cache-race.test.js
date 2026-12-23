const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { cache, clearCache, cacheService } = require('../src/middleware/cache.middleware');

/** A minimal Express-like request and response for one anonymous GET. */
const call = (url) => {
  const req = { method: 'GET', headers: {}, originalUrl: url };
  const sent = [];
  const res = {
    statusCode: 200,
    json(data) {
      sent.push(data);
      return this;
    },
  };
  return { req, res, sent };
};

/** Runs the cache middleware; returns the response's json function to call "later". */
const start = (url) => {
  const { req, res, sent } = call(url);
  let handled = false;
  cache(300)(req, res, () => {
    handled = true;
  });
  return { res, sent, handled };
};

describe('response cache and writes that clear it', () => {
  beforeEach(() => cacheService.clear());

  it('stores a response when nothing was cleared while it ran', () => {
    const first = start('/api/products/ring');
    assert.equal(first.handled, true);
    first.res.json({ stock: 3 });
    const second = start('/api/products/ring');
    assert.equal(second.handled, false, 'served from the cache');
    assert.deepEqual(second.sent, [{ stock: 3 }]);
  });

  it('does not store a response computed before a write that cleared the cache meanwhile', () => {
    // A shopper's read starts and reads stock 3 from the database...
    const read = start('/api/products/ring');
    // ...the admin's stock update finishes and clears the product cache...
    clearCache('/api/products');
    // ...then the shopper's response (with the old stock) is sent
    read.res.json({ stock: 3 });
    assert.deepEqual(read.sent, [{ stock: 3 }], 'the shopper still gets an answer');

    const next = start('/api/products/ring');
    assert.equal(next.handled, true, 'the old answer was not cached: the next request reads the database');
  });

  it('never caches requests with an Authorization header', () => {
    const { req, res } = call('/api/products/ring');
    req.headers.authorization = 'Bearer x';
    let handled = false;
    cache(300)(req, res, () => {
      handled = true;
    });
    res.json({ stock: 1 });
    assert.equal(handled, true);
    assert.equal(start('/api/products/ring').handled, true);
  });
});
