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

const stockOf = async (product) => (await Product.findById(product._id).lean()).stock;

describe('BE-03 stock is taken atomically', () => {
  it('refuses two lines of a stock-1 product and leaves the stock at 1', async () => {
    const { token } = await createUser();
    const product = await createProduct({ stock: 1 });
    const line = { product: product._id.toString(), quantity: 1 };

    const res = await api(app, token).post('/api/orders').send(orderBody([line, line]));

    assert.equal(res.status, 400);
    assert.match(res.body.message, /Only 1 left of/);
    assert.equal(await stockOf(product), 1);
    assert.equal(await Order.countDocuments(), 0);
  });

  it('lets exactly one of two concurrent orders for a stock-1 product through', async () => {
    const buyerA = await createUser();
    const buyerB = await createUser();
    const product = await createProduct({ stock: 1 });
    const body = orderBody([{ product: product._id.toString(), quantity: 1 }]);

    const results = await Promise.all([
      api(app, buyerA.token).post('/api/orders').send(body),
      api(app, buyerB.token).post('/api/orders').send(body),
    ]);

    const statuses = results.map((res) => res.status).sort();
    assert.deepEqual(statuses, [201, 400]);
    assert.equal(await stockOf(product), 0);
    assert.equal(await Order.countDocuments(), 1);
  });

  it('puts back the stock of earlier lines when a later line runs out', async () => {
    const { token } = await createUser();
    const plenty = await createProduct({ stock: 5 });
    const scarce = await createProduct({ stock: 1 });

    const res = await api(app, token)
      .post('/api/orders')
      .send(
        orderBody([
          { product: plenty._id.toString(), quantity: 2 },
          { product: scarce._id.toString(), quantity: 2 },
        ])
      );

    assert.equal(res.status, 400);
    assert.equal(await stockOf(plenty), 5);
    assert.equal(await stockOf(scarce), 1);
  });

  it('decrements stock by the ordered quantity and prices from the database', async () => {
    const { token } = await createUser();
    const product = await createProduct({ stock: 3, price: 1000 });

    const res = await api(app, token)
      .post('/api/orders')
      .send(orderBody([{ product: product._id.toString(), quantity: 2, price: 1 }]));

    assert.equal(res.status, 201);
    const { order } = res.body.data;
    assert.equal(order.subtotal, 2000);
    // No Settings document: the old hard-coded rules apply (200 shipping under 5000, no tax)
    assert.equal(order.shippingCharge, 200);
    assert.equal(order.tax, 0);
    assert.equal(order.totalAmount, 2200);
    assert.match(order.orderNumber, /^VJ\d{4}[0-9A-Z]{10,}$/);
    assert.equal(await stockOf(product), 1);
  });

  it('refuses an inactive (soft-deleted) product (BE-32)', async () => {
    const { token } = await createUser();
    const product = await createProduct({ stock: 3, isActive: false });

    const res = await api(app, token)
      .post('/api/orders')
      .send(orderBody([{ product: product._id.toString(), quantity: 1 }]));

    assert.equal(res.status, 400);
    assert.match(res.body.message, /no longer available/);
    assert.equal(await stockOf(product), 3);
  });
});

describe('BE-02 order bodies are validated', () => {
  it('refuses a fractional quantity with 400 and field errors', async () => {
    const { token } = await createUser();
    const product = await createProduct();

    const res = await api(app, token)
      .post('/api/orders')
      .send(orderBody([{ product: product._id.toString(), quantity: 1.5 }]));

    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
    assert.ok(res.body.errors.some((error) => error.field === 'items[0].quantity'));
    assert.equal(await stockOf(product), 5);
  });

  it('refuses a missing shipping address and an unknown payment method', async () => {
    const { token } = await createUser();
    const product = await createProduct();

    const res = await api(app, token)
      .post('/api/orders')
      .send({ items: [{ product: product._id.toString(), quantity: 1 }], paymentMethod: 'cash' });

    assert.equal(res.status, 400);
    const fields = res.body.errors.map((error) => error.field);
    assert.ok(fields.includes('shippingAddress'));
    assert.ok(fields.includes('paymentMethod'));
  });

  it('answers 400 for a malformed order id', async () => {
    const { token } = await createUser();
    const res = await api(app, token).get('/api/orders/not-an-id');
    assert.equal(res.status, 400);
    assert.equal(res.body.message, 'Invalid order ID');
  });
});

describe('BE-04 order status transitions', () => {
  const placeOrder = async (quantity = 2) => {
    const buyer = await createUser();
    const product = await createProduct({ stock: 5 });
    const res = await api(app, buyer.token)
      .post('/api/orders')
      .send(orderBody([{ product: product._id.toString(), quantity }]));
    assert.equal(res.status, 201);
    return { product, order: res.body.data.order };
  };

  it('restores stock once when an order is cancelled twice', async () => {
    const admin = await createUser({ role: 'admin' });
    const { product, order } = await placeOrder(2);
    assert.equal(await stockOf(product), 3);

    const first = await api(app, admin.token)
      .put(`/api/orders/${order._id}/status`)
      .send({ status: 'cancelled', note: 'Customer asked' });
    const second = await api(app, admin.token)
      .put(`/api/orders/${order._id}/status`)
      .send({ status: 'cancelled' });

    assert.equal(first.status, 200);
    assert.equal(second.status, 400);
    assert.equal(await stockOf(product), 5);
  });

  it('restores stock once when two cancels race', async () => {
    const admin = await createUser({ role: 'admin' });
    const { product, order } = await placeOrder(2);

    const results = await Promise.all([
      api(app, admin.token).put(`/api/orders/${order._id}/status`).send({ status: 'cancelled' }),
      api(app, admin.token).put(`/api/orders/${order._id}/status`).send({ status: 'cancelled' }),
    ]);

    assert.equal(results.filter((res) => res.status === 200).length, 1);
    assert.equal(await stockOf(product), 5);
  });

  it('forbids leaving cancelled and going back from delivered', async () => {
    const admin = await createUser({ role: 'admin' });
    const { order } = await placeOrder(1);
    const adminApi = api(app, admin.token);

    await adminApi.put(`/api/orders/${order._id}/status`).send({ status: 'cancelled' }).expect(200);
    const reopen = await adminApi.put(`/api/orders/${order._id}/status`).send({ status: 'processing' });
    assert.equal(reopen.status, 400);

    const { order: other } = await placeOrder(1);
    await adminApi.put(`/api/orders/${other._id}/status`).send({ status: 'shipped' }).expect(200);
    await adminApi.put(`/api/orders/${other._id}/status`).send({ status: 'delivered' }).expect(200);
    const back = await adminApi.put(`/api/orders/${other._id}/status`).send({ status: 'pending' });
    assert.equal(back.status, 400);

    const delivered = await Order.findById(other._id).lean();
    assert.equal(delivered.orderStatus, 'delivered');
    assert.equal(delivered.paymentStatus, 'completed'); // cash collected on delivery
  });
});

describe('BE-05 coupons at checkout', () => {
  const coupon = (overrides = {}) =>
    Coupon.create({
      code: 'SAVE10',
      discountType: 'percentage',
      discountValue: 10,
      validUntil: new Date(Date.now() + 24 * 60 * 60 * 1000),
      usageLimit: 5,
      ...overrides,
    });

  it('applies the discount server-side and counts one use', async () => {
    const { token } = await createUser();
    const product = await createProduct({ price: 1000 });
    await coupon();

    const res = await api(app, token)
      .post('/api/orders')
      .send(orderBody([{ product: product._id.toString(), quantity: 1 }], { couponCode: 'save10' }));

    assert.equal(res.status, 201);
    const { order } = res.body.data;
    assert.equal(order.couponCode, 'SAVE10');
    assert.equal(order.discount, 100);
    assert.equal(order.totalAmount, 1000 - 100 + 200);
    assert.equal((await Coupon.findOne({ code: 'SAVE10' })).usedCount, 1);
  });

  it('refuses an unknown coupon with 400 and takes no stock', async () => {
    const { token } = await createUser();
    const product = await createProduct({ stock: 2 });

    const res = await api(app, token)
      .post('/api/orders')
      .send(orderBody([{ product: product._id.toString(), quantity: 1 }], { couponCode: 'NOPE' }));

    assert.equal(res.status, 400);
    assert.equal(res.body.message, 'Invalid coupon code');
    assert.equal(await stockOf(product), 2);
  });

  it('lets only one order take the last use of a coupon', async () => {
    const buyerA = await createUser();
    const buyerB = await createUser();
    const product = await createProduct({ stock: 5 });
    await coupon({ usageLimit: 1 });
    const body = orderBody([{ product: product._id.toString(), quantity: 1 }], { couponCode: 'SAVE10' });

    const results = await Promise.all([
      api(app, buyerA.token).post('/api/orders').send(body),
      api(app, buyerB.token).post('/api/orders').send(body),
    ]);

    assert.deepEqual(results.map((res) => res.status).sort(), [201, 400]);
    assert.equal((await Coupon.findOne({ code: 'SAVE10' })).usedCount, 1);
    assert.equal(await stockOf(product), 4); // the refused order gave its stock back
  });

  it('gives the coupon use back once when the order is cancelled (even twice)', async () => {
    const admin = await createUser({ role: 'admin' });
    const buyer = await createUser();
    const product = await createProduct({ stock: 5 });
    await coupon({ usageLimit: 1 });
    const body = orderBody([{ product: product._id.toString(), quantity: 1 }], { couponCode: 'SAVE10' });

    const first = await api(app, buyer.token).post('/api/orders').send(body);
    assert.equal(first.status, 201);
    assert.equal((await Coupon.findOne({ code: 'SAVE10' })).usedCount, 1);

    const cancel = () =>
      api(app, admin.token).put(`/api/orders/${first.body.data.order._id}/status`).send({ status: 'cancelled' });
    await Promise.all([cancel(), cancel()]);
    await cancel();
    assert.equal((await Coupon.findOne({ code: 'SAVE10' })).usedCount, 0);

    const again = await api(app, buyer.token).post('/api/orders').send(body);
    assert.equal(again.status, 201);
    assert.equal((await Coupon.findOne({ code: 'SAVE10' })).usedCount, 1);
  });

  it('expires unpaid online orders once, giving back stock and coupon', async () => {
    const { expireUnpaidOrders } = require('../src/controllers/orderController');
    const buyer = await createUser();
    const product = await createProduct({ stock: 2 });
    await coupon({ usageLimit: 1 });
    const placed = await api(app, buyer.token)
      .post('/api/orders')
      .send(
        orderBody([{ product: product._id.toString(), quantity: 1 }], {
          couponCode: 'SAVE10',
          paymentMethod: 'razorpay',
        })
      );
    assert.equal(placed.status, 201);
    assert.equal(await stockOf(product), 1);

    // Not yet stale: nothing happens
    assert.equal(await expireUnpaidOrders({ ttlMinutes: 30 }), 0);

    const later = new Date(Date.now() + 31 * 60 * 1000);
    const [firstRun, secondRun] = await Promise.all([
      expireUnpaidOrders({ ttlMinutes: 30, now: later }),
      expireUnpaidOrders({ ttlMinutes: 30, now: later }),
    ]);
    assert.equal(firstRun + secondRun, 1);
    assert.equal(await stockOf(product), 2);
    assert.equal((await Coupon.findOne({ code: 'SAVE10' })).usedCount, 0);
    const expired = await Order.findById(placed.body.data.order._id).lean();
    assert.equal(expired.orderStatus, 'cancelled');
    assert.equal(expired.couponReleased, true);
  });

  it('POST /coupons/validate answers 400 for a non-string code (BE-06)', async () => {
    const { token } = await createUser();
    await coupon();

    const asNumber = await api(app, token).post('/api/coupons/validate').send({ code: 123, orderAmount: 1000 });
    const asObject = await api(app, token)
      .post('/api/coupons/validate')
      .send({ code: { $gt: '' }, orderAmount: 1000 });
    const valid = await api(app, token).post('/api/coupons/validate').send({ code: 'save10', orderAmount: 1000 });

    assert.equal(asNumber.status, 400);
    assert.equal(asObject.status, 400);
    assert.equal(valid.status, 200);
    assert.equal(valid.body.data.discountAmount, 100);
  });
});

describe('BE-20 checkout follows the admin settings', () => {
  it('uses shipping and GST from Settings and enforces the COD maximum', async () => {
    const { token } = await createUser();
    const product = await createProduct({ price: 1000, stock: 5 });
    await Settings.create({
      shipping: { enabled: true, freeShippingThreshold: 5000, defaultShippingCharge: 100 },
      tax: { enabled: true, gstRate: 3, includedInPrice: false },
      paymentGateways: { cod: { enabled: true, minOrderAmount: 0, maxOrderAmount: 2000 } },
    });

    const small = await api(app, token)
      .post('/api/orders')
      .send(orderBody([{ product: product._id.toString(), quantity: 1 }]));
    assert.equal(small.status, 201);
    assert.equal(small.body.data.order.shippingCharge, 100);
    // Prices include GST: 3% of a ₹1,000 price is the ₹29.13 inside it, never added on top
    assert.equal(small.body.data.order.tax, 29.13);
    assert.equal(small.body.data.order.totalAmount, 1100);

    const large = await api(app, token)
      .post('/api/orders')
      .send(orderBody([{ product: product._id.toString(), quantity: 2 }]));
    assert.equal(large.status, 400);
    assert.match(large.body.message, /Cash on delivery is available for orders up to/);
    assert.equal(await stockOf(product), 4);
  });
});

describe('Prices include GST', () => {
  it('charges exactly the listed ₹1,500 and reports the ₹43.69 GST inside it', async () => {
    const { token } = await createUser();
    const product = await createProduct({ price: 1500, stock: 2 });
    await Settings.create({
      shipping: { enabled: true, freeShippingThreshold: 1000, defaultShippingCharge: 100 },
      tax: { enabled: true, gstRate: 3, includedInPrice: false },
    });

    const res = await api(app, token)
      .post('/api/orders')
      .send(orderBody([{ product: product._id.toString(), quantity: 1 }]));

    assert.equal(res.status, 201);
    const order = res.body.data.order;
    assert.equal(order.subtotal, 1500);
    assert.equal(order.shippingCharge, 0);
    assert.equal(order.tax, 43.69);
    assert.equal(order.totalAmount, 1500);
  });

  it('adds shipping, and only shipping, below the free-shipping threshold', async () => {
    const { token } = await createUser();
    const product = await createProduct({ price: 1500, stock: 2 });
    await Settings.create({
      shipping: { enabled: true, freeShippingThreshold: 5000, defaultShippingCharge: 100 },
      tax: { enabled: true, gstRate: 3 },
    });

    const res = await api(app, token)
      .post('/api/orders')
      .send(orderBody([{ product: product._id.toString(), quantity: 1 }]));

    assert.equal(res.status, 201);
    assert.equal(res.body.data.order.tax, 43.69);
    assert.equal(res.body.data.order.totalAmount, 1600);
  });
});

describe('BE-36 an order whose customer was deleted', () => {
  it('still opens for an admin and is refused to other customers', async () => {
    const admin = await createUser({ role: 'admin' });
    const buyer = await createUser();
    const stranger = await createUser();
    const product = await createProduct();
    const res = await api(app, buyer.token)
      .post('/api/orders')
      .send(orderBody([{ product: product._id.toString(), quantity: 1 }]));
    const orderId = res.body.data.order._id;
    await buyer.user.deleteOne();

    const asAdmin = await api(app, admin.token).get(`/api/orders/${orderId}`);
    const asStranger = await api(app, stranger.token).get(`/api/orders/${orderId}`);

    assert.equal(asAdmin.status, 200);
    assert.equal(asStranger.status, 403);
  });
});
