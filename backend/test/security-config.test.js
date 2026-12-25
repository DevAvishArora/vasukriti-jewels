/**
 * Boot-time secret checks, the CORS allow-list, log redaction and the public form limits.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, stopTestApp, resetDb, api, createUser, createProduct } = require('./helpers/setup');

const { authSecretProblems, assertAuthSecrets } = require('../src/config/authSecrets');
const { isAllowedOrigin } = require('../src/config/cors');
const { redactUrl } = require('../src/utils/redact');

let app;

before(async () => {
  app = await startTestApp();
});
after(stopTestApp);
beforeEach(() => resetDb());

const STRONG = 'Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZmdoaWpr';
const STRONG_2 = 'cXV4cXV1eGNvcmdlZ3JhdWx0Z2FycGx5d2FsZG9mcmVk';
const silent = { error() {}, warn() {} };

describe('token secret checks at boot', () => {
  it('accepts two long, different secrets', () => {
    assert.deepEqual(authSecretProblems({ JWT_SECRET: STRONG, JWT_REFRESH_SECRET: STRONG_2 }), []);
  });

  it('names missing, short, sample and shared secrets', () => {
    assert.equal(authSecretProblems({}).length, 2);
    assert.match(authSecretProblems({ JWT_SECRET: 'short', JWT_REFRESH_SECRET: STRONG_2 })[0], /shorter than 32/);
    assert.match(
      authSecretProblems({ JWT_SECRET: 'your_jwt_secret_change_me_in_production_please', JWT_REFRESH_SECRET: STRONG_2 }).join(),
      /sample/
    );
    assert.match(authSecretProblems({ JWT_SECRET: STRONG, JWT_REFRESH_SECRET: STRONG }).join(), /different/);
  });

  it('stops production and staging, and only warns in development', () => {
    for (const NODE_ENV of ['production', 'staging']) {
      assert.throws(() => assertAuthSecrets(silent, { NODE_ENV, JWT_SECRET: 'short', JWT_REFRESH_SECRET: STRONG_2 }));
    }
    assert.doesNotThrow(() => assertAuthSecrets(silent, { NODE_ENV: 'development', JWT_SECRET: 'short' }));
    assert.doesNotThrow(() => assertAuthSecrets(silent, { NODE_ENV: 'production', JWT_SECRET: STRONG, JWT_REFRESH_SECRET: STRONG_2 }));
  });
});

describe('CORS', () => {
  it("allows the shop's sites and its Vercel deployments, and refuses other sites", () => {
    for (const origin of [
      'https://www.vasukriti.store',
      'https://dev.vasukriti.store',
      'https://vasukriti-git-feature-x-avish.vercel.app',
      'https://vasukriti-jewels.vercel.app',
      'http://localhost:3000',
    ]) {
      assert.equal(isAllowedOrigin(origin, {}), true, origin);
    }
    for (const origin of [
      'https://evil.vercel.app',
      'https://vasukriti.store.evil.com',
      'http://dev.vasukriti.store',
      'https://evilvasukriti.store',
      'null',
    ]) {
      assert.equal(isAllowedOrigin(origin, {}), false, origin);
    }
    assert.equal(isAllowedOrigin('https://shop.example.in', { CORS_ORIGINS: 'https://shop.example.in' }), true);
  });

  it('answers 403 to a browser on another site', async () => {
    const res = await api(app).get('/api/products').set('Origin', 'https://evil.vercel.app');
    assert.equal(res.status, 403);
    const ok = await api(app).get('/api/products').set('Origin', 'https://www.vasukriti.store');
    assert.equal(ok.headers['access-control-allow-origin'], 'https://www.vasukriti.store');
  });
});

describe('log redaction', () => {
  it('drops verification and other tokens from logged URLs', () => {
    assert.equal(redactUrl('/api/auth/verify-email/abc123def?x=1'), '/api/auth/verify-email/[redacted]?x=1');
    assert.equal(redactUrl('/reset-password?token=s3cr3t&next=/'), '/reset-password?token=[redacted]&next=/');
    assert.equal(redactUrl('/api/products?search=ring'), '/api/products?search=ring');
    assert.equal(redactUrl('/order-status?accessToken=s3cr3t'), '/order-status?accessToken=[redacted]');
  });
});

describe('form limits', () => {
  it('takes 5 contact messages an hour from one address', async () => {
    const ip = '203.0.113.50';
    const message = { name: 'Asha Rao', email: 'asha@example.com', subject: 'Sizing', message: 'Do the bangles come in 2.6?' };
    for (let i = 0; i < 5; i++) {
      assert.equal((await api(app, undefined, ip).post('/api/contact').send(message)).status, 201);
    }
    assert.equal((await api(app, undefined, ip).post('/api/contact').send(message)).status, 429);
  });

  it('takes 10 new reviews an hour from one account', async () => {
    const { token } = await createUser();
    const statuses = [];
    for (let i = 0; i < 11; i++) {
      const product = await createProduct();
      statuses.push((await api(app, token).post('/api/reviews').send({ product: product._id, rating: 5, comment: 'Lovely colours' })).status);
    }
    assert.equal(statuses.filter((s) => s === 201).length, 10);
    assert.equal(statuses[10], 429);
  });
});
