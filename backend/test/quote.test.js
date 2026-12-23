const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  startTestApp,
  stopTestApp,
  resetDb,
  api,
  createUser,
  createProduct,
  orderBody,
} = require('./helpers/setup');

const Product = require('../src/models/Product');
const Order = require('../src/models/Order');
const Coupon = require('../src/models/Coupon');
const Settings = require('../src/models/Settings');

let app;

before(async () => {
  app = await startTestApp();
});
after(stopTestApp);
beforeEach(resetDb);

const coupon = (overrides = {}) =>
  Coupon.create({
    code: 'SAVE10',
    discountType: 'percentage',
    discountValue: 10,
    validUntil: new Date(Date.now() + 24 * 60 * 60 * 1000),
    usageLimit: 5,
    ...overrides,
  });

const settings = () =>
  Settings.create({
    shipping: { enabled: true, freeShippingThreshold: 5000, defaultShippingCharge: 100 },
    tax: { enabled: true, gstRate: 3, includedInPrice: false },
    paymentGateways: { cod: { enabled: true, minOrderAmount: 0, maxOrderAmount: 2000 } },
  });

const line = (product, quantity = 1) => ({ product: product._id.toString(), quantity });

describe('POST /api/orders/quote prices a cart as POST /orders would charge it', () => {
  it('returns the same totals the order is then created with, and writes nothing', async () => {
    const { token } = await createUser();
    const product = await createProduct({ price: 1000, discount: 10, stock: 3 });
    await settings();
    const savedCoupon = await coupon();

    const quote = await api(app, token)
      .post('/api/orders/quote')
      .send({ items: [line(product, 2)], couponCode: 'save10', paymentMethod: 'cod' });

    assert.equal(quote.status, 200);
    const q = quote.body.data;
    // 2 x 900 = 1800; 10% coupon = 180; 1620 includes 3% GST of 47.18; shipping 100 (below 5000)
    assert.deepEqual(
      { subtotal: q.subtotal, discount: q.discount, shippingCharge: q.shippingCharge, tax: q.tax, totalAmount: q.totalAmount },
      { subtotal: 1800, discount: 180, shippingCharge: 100, tax: 47.18, totalAmount: 1720 }
    );
    assert.equal(q.couponCode, 'SAVE10');
    assert.deepEqual(q.cod, { available: true, reason: null });

    // Nothing was written: stock, coupon uses and orders are untouched
    assert.equal((await Product.findById(product._id).lean()).stock, 3);
    assert.equal((await Coupon.findById(savedCoupon._id).lean()).usedCount, 0);
    assert.equal(await Order.countDocuments(), 0);

    const order = await api(app, token)
      .post('/api/orders')
      .send(orderBody([line(product, 2)], { couponCode: 'SAVE10' }));
    assert.equal(order.status, 201);
    const o = order.body.data.order;
    assert.deepEqual(
      { subtotal: o.subtotal, discount: o.discount, shippingCharge: o.shippingCharge, tax: o.tax, totalAmount: o.totalAmount },
      { subtotal: q.subtotal, discount: q.discount, shippingCharge: q.shippingCharge, tax: q.tax, totalAmount: q.totalAmount }
    );
  });

  it('says when cash on delivery is over the limit, without refusing the quote', async () => {
    const { token } = await createUser();
    const product = await createProduct({ price: 3000 });
    await settings();

    const res = await api(app, token).post('/api/orders/quote').send({ items: [line(product)] });

    assert.equal(res.status, 200);
    assert.equal(res.body.data.cod.available, false);
    assert.match(res.body.data.cod.reason, /up to ₹2000/);
  });

  it('offers cash on delivery by default, with or without a Settings document', async () => {
    const { token } = await createUser();
    const product = await createProduct({ price: 1000 });

    const noSettings = await api(app, token).post('/api/orders/quote').send({ items: [line(product)] });
    assert.equal(noSettings.body.data.cod.available, true);

    await Settings.create({});
    const defaults = await api(app, token).post('/api/orders/quote').send({ items: [line(product)] });
    assert.equal(defaults.body.data.cod.available, true);
  });

  it('refuses a quantity above stock with the same message as the order', async () => {
    const { token } = await createUser();
    const product = await createProduct({ stock: 1 });

    const res = await api(app, token).post('/api/orders/quote').send({ items: [line(product, 2)] });

    assert.equal(res.status, 400);
    assert.match(res.body.message, /Only 1 left of/);
  });

  it('marks an unusable coupon as a couponCode field error', async () => {
    const { token } = await createUser();
    const product = await createProduct();

    const res = await api(app, token)
      .post('/api/orders/quote')
      .send({ items: [line(product)], couponCode: 'NOPE' });

    assert.equal(res.status, 400);
    assert.equal(res.body.errors[0].field, 'couponCode');
  });

  it('needs a login and valid lines', async () => {
    const product = await createProduct();
    const anonymous = await api(app).post('/api/orders/quote').send({ items: [line(product)] });
    assert.equal(anonymous.status, 401);

    const { token } = await createUser();
    const bad = await api(app, token).post('/api/orders/quote').send({ items: [] });
    assert.equal(bad.status, 400);
    assert.ok(Array.isArray(bad.body.errors));
  });

  it('does not need a verified email, unlike placing the order', async () => {
    const { token } = await createUser({ isVerified: false });
    const product = await createProduct();

    const res = await api(app, token).post('/api/orders/quote').send({ items: [line(product)] });

    assert.equal(res.status, 200);
  });

  it('still requires paymentMethod when placing an order', async () => {
    const { token } = await createUser();
    const product = await createProduct();

    const res = await api(app, token)
      .post('/api/orders')
      .send(orderBody([line(product)], { paymentMethod: undefined }));

    assert.equal(res.status, 400);
    assert.equal(res.body.errors[0].field, 'paymentMethod');
  });
});
