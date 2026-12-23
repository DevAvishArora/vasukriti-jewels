const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, stopTestApp, resetDb, api, createUser } = require('./helpers/setup');

const Coupon = require('../src/models/Coupon');

let app;
let admin;
let staff;
let customer;

before(async () => {
  app = await startTestApp();
  await resetDb();
  admin = await createUser({ role: 'admin' });
  staff = await createUser({ role: 'staff' });
  customer = await createUser();
});
after(stopTestApp);
beforeEach(() => resetDb({ keep: ['users'] }));

const inDays = (days) => new Date(Date.now() + days * 86400000).toISOString();

/** The body the admin "create coupon" form sends. */
const couponForm = (overrides = {}) => ({
  code: 'festive10',
  description: 'Festive offer',
  discountType: 'percentage',
  discountValue: 10,
  minOrderAmount: 0,
  maxDiscountAmount: null,
  validFrom: new Date().toISOString(),
  validUntil: inDays(30),
  usageLimit: null,
  ...overrides,
});

describe('admin coupon CRUD', () => {
  it('creates, lists, reads, updates, toggles and deletes a coupon (staff can run coupons)', async () => {
    const created = await api(app, staff.token).post('/api/coupons').send(couponForm());
    assert.equal(created.status, 201);
    assert.equal(created.body.data.code, 'FESTIVE10');
    const id = created.body.data._id;

    const list = await api(app, admin.token).get('/api/coupons?search=festive');
    assert.equal(list.status, 200);
    assert.equal(list.body.data.coupons.length, 1);

    assert.equal((await api(app, admin.token).get(`/api/coupons/${id}`)).body.data.code, 'FESTIVE10');

    const updated = await api(app, admin.token).put(`/api/coupons/${id}`).send({ discountValue: 15, code: 'festive15' });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.data.discountValue, 15);
    assert.equal(updated.body.data.code, 'FESTIVE15');

    const toggled = await api(app, admin.token).patch(`/api/coupons/${id}/toggle`);
    assert.equal(toggled.status, 200);
    assert.equal(toggled.body.data.isActive, false);

    const stats = await api(app, admin.token).get('/api/coupons/stats');
    assert.equal(stats.status, 200);
    assert.equal(stats.body.data.total, 1);
    assert.equal(stats.body.data.active, 0);

    assert.equal((await api(app, admin.token).delete(`/api/coupons/${id}`)).status, 200);
    assert.equal(await Coupon.countDocuments(), 0);
    assert.equal((await api(app, admin.token).get(`/api/coupons/${id}`)).status, 404);
  });

  it('refuses a create without a code, type, value or end date with 400, not 500', async () => {
    for (const missing of ['code', 'discountType', 'discountValue', 'validUntil']) {
      const body = couponForm();
      delete body[missing];
      const res = await api(app, admin.token).post('/api/coupons').send(body);
      assert.equal(res.status, 400, `${missing}: ${res.body.message}`);
      assert.equal(res.body.errors[0].field, missing);
    }
    assert.equal(await Coupon.countDocuments(), 0);
  });

  it('refuses non-text codes, unknown types, zero or negative values and bad dates with 400', async () => {
    const bad = [
      { code: ['A'] },
      { code: { $gt: '' } },
      { discountType: 'bogof' },
      { discountValue: 0 },
      { discountValue: -5 },
      { validUntil: 'next week' },
      { usageLimit: 0 },
      { minOrderAmount: -1 },
    ];
    for (const overrides of bad) {
      const res = await api(app, admin.token).post('/api/coupons').send(couponForm(overrides));
      assert.equal(res.status, 400, JSON.stringify(overrides));
    }
    assert.equal(await Coupon.countDocuments(), 0);
  });

  it('refuses a percentage over 100 and a duplicate code with 400', async () => {
    assert.equal((await api(app, admin.token).post('/api/coupons').send(couponForm({ discountValue: 150 }))).status, 400);
    assert.equal((await api(app, admin.token).post('/api/coupons').send(couponForm())).status, 201);
    const dup = await api(app, admin.token).post('/api/coupons').send(couponForm({ code: 'FESTIVE10' }));
    assert.equal(dup.status, 400);
    assert.match(dup.body.message, /already exists/);
  });

  it('refuses a non-text code on update with 400 and leaves the coupon unchanged', async () => {
    const id = (await api(app, admin.token).post('/api/coupons').send(couponForm())).body.data._id;
    const res = await api(app, admin.token).put(`/api/coupons/${id}`).send({ code: ['X'] });
    assert.equal(res.status, 400);
    assert.equal((await Coupon.findById(id)).code, 'FESTIVE10');
  });
});

describe('coupon rules hold after an update', () => {
  const create = async (overrides) => (await api(app, admin.token).post('/api/coupons').send(couponForm(overrides))).body.data;

  it('refuses a value-only update that takes a percentage coupon past 100%', async () => {
    const coupon = await create({ discountType: 'percentage', discountValue: 10 });
    const res = await api(app, admin.token).put(`/api/coupons/${coupon._id}`).send({ discountValue: 150 });
    assert.equal(res.status, 400);
    assert.equal((await Coupon.findById(coupon._id)).discountValue, 10);
  });

  it('refuses a type-only update from fixed 500 to percentage', async () => {
    const coupon = await create({ code: 'FLAT500', discountType: 'fixed', discountValue: 500 });
    const res = await api(app, admin.token).put(`/api/coupons/${coupon._id}`).send({ discountType: 'percentage' });
    assert.equal(res.status, 400);
    assert.equal((await Coupon.findById(coupon._id)).discountType, 'fixed');
  });

  it('refuses an end date on or before the start date, on create and on update', async () => {
    const start = inDays(10);
    const bad = await api(app, admin.token).post('/api/coupons').send(couponForm({ validFrom: start, validUntil: inDays(5) }));
    assert.equal(bad.status, 400);
    const coupon = await create({ validFrom: inDays(1), validUntil: inDays(30) });
    const res = await api(app, admin.token).put(`/api/coupons/${coupon._id}`).send({ validFrom: inDays(40) });
    assert.equal(res.status, 400);
  });

  it('still accepts a normal update', async () => {
    const coupon = await create({ discountType: 'percentage', discountValue: 10 });
    const res = await api(app, admin.token).put(`/api/coupons/${coupon._id}`).send({ discountValue: 100, validUntil: inDays(60) });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.discountValue, 100);
  });
});

describe('coupon flags are real booleans', () => {
  it("refuses isActive given as text ('false', '0', 'true') on create and update, so 'false' never means active", async () => {
    for (const isActive of ['false', '0', 'true', 1]) {
      const res = await api(app, admin.token).post('/api/coupons').send(couponForm({ isActive }));
      assert.equal(res.status, 400, JSON.stringify(isActive));
    }
    assert.equal(await Coupon.countDocuments(), 0);
    const id = (await api(app, admin.token).post('/api/coupons').send(couponForm({ isActive: true }))).body.data._id;
    const res = await api(app, admin.token).put(`/api/coupons/${id}`).send({ isActive: 'false' });
    assert.equal(res.status, 400);
    assert.equal((await Coupon.findById(id)).isActive, true);
    const off = await api(app, admin.token).put(`/api/coupons/${id}`).send({ isActive: false });
    assert.equal(off.body.data.isActive, false);
  });
});

describe('POST /coupons/validate', () => {
  it('prices a valid code for a logged-in customer', async () => {
    await api(app, admin.token).post('/api/coupons').send(couponForm({ maxDiscountAmount: 50 }));
    const res = await api(app, customer.token).post('/api/coupons/validate').send({ code: 'festive10', orderAmount: 1000 });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.discountAmount, 50);
    assert.equal(res.body.data.finalAmount, 950);
  });

  it('answers 404 for an unknown code and 400 for an expired, inactive or used-up one', async () => {
    await Coupon.create([
      { code: 'OLD', discountType: 'fixed', discountValue: 100, validFrom: inDays(-10), validUntil: inDays(-1) },
      { code: 'OFF', discountType: 'fixed', discountValue: 100, validUntil: inDays(5), isActive: false },
      { code: 'USED', discountType: 'fixed', discountValue: 100, validUntil: inDays(5), usageLimit: 1, usedCount: 1 },
      { code: 'BIG', discountType: 'fixed', discountValue: 100, validUntil: inDays(5), minimumOrderValue: 5000 },
    ]);
    const check = (code) => api(app, customer.token).post('/api/coupons/validate').send({ code, orderAmount: 1000 });
    assert.equal((await check('NOPE')).status, 404);
    for (const code of ['OLD', 'OFF', 'USED', 'BIG']) assert.equal((await check(code)).status, 400, code);
  });

  it('refuses a missing or non-positive order amount with 400', async () => {
    for (const orderAmount of [undefined, 0, -10, 'lots']) {
      const res = await api(app, customer.token).post('/api/coupons/validate').send({ code: 'X', orderAmount });
      assert.equal(res.status, 400);
    }
  });
});
