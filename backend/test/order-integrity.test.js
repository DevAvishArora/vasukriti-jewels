/**
 * Ways to get an order for free or cheaper, and the guards against each: client-sent prices and
 * totals, odd quantities, per-customer coupon limits, unpaid online orders being sent, hand-set
 * payment statuses, open-order caps, and the Razorpay webhook (currency, failures, refunds).
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const { startTestApp, stopTestApp, resetDb, api, createUser, createProduct, orderBody } = require('./helpers/setup');

const Order = require('../src/models/Order');
const Coupon = require('../src/models/Coupon');
const Product = require('../src/models/Product');
const { installStubs } = require('./helpers/stubs');

let app;

before(async () => {
  app = await startTestApp();
  installStubs();
});
after(stopTestApp);
beforeEach(() => resetDb());

const line = (product, quantity = 1) => ({ product: product._id.toString(), quantity });
const place = (buyer, items, overrides) => api(app, buyer.token).post('/api/orders').send(orderBody(items, overrides));

describe('the server prices every order itself', () => {
  it('ignores prices, totals, discounts, shipping and statuses sent by the client', async () => {
    const buyer = await createUser();
    const product = await createProduct({ price: 1200, stock: 5 });
    const res = await place(buyer, [{ ...line(product, 2), price: 1, subtotal: 2 }], {
      subtotal: 1,
      discount: 5000,
      shippingCharge: 0,
      tax: 0,
      totalAmount: 1,
      paymentStatus: 'completed',
      orderStatus: 'delivered',
      user: (await createUser()).user._id.toString(),
    });
    assert.equal(res.status, 201);
    const order = res.body.data.order;
    assert.equal(order.items[0].price, 1200);
    assert.equal(order.subtotal, 2400);
    assert.equal(order.discount, 0);
    assert.equal(order.totalAmount, 2400 + order.shippingCharge);
    assert.equal(order.paymentStatus, 'pending');
    assert.equal(order.orderStatus, 'pending');
    assert.equal(String(order.user._id ?? order.user), String(buyer.user._id));
  });

  it('refuses zero, negative, fractional, huge and non-numeric quantities, and inactive products', async () => {
    const buyer = await createUser();
    const product = await createProduct({ stock: 500 });
    for (const quantity of [0, -1, 1.5, '2.5', 101, 1e9, 'abc', null]) {
      const res = await place(buyer, [{ product: product._id.toString(), quantity }]);
      assert.equal(res.status, 400, `quantity ${JSON.stringify(quantity)}`);
    }
    const retired = await createProduct({ isActive: false });
    assert.equal((await place(buyer, [line(retired)])).status, 400);
    assert.equal(await Order.countDocuments(), 0);
    assert.equal((await Product.findById(product._id)).stock, 500);
  });

  it('merges duplicate lines before the stock check, so two lines cannot each take the last piece', async () => {
    const buyer = await createUser();
    const product = await createProduct({ stock: 1 });
    const res = await place(buyer, [line(product), line(product)]);
    assert.equal(res.status, 400);
    assert.equal((await Product.findById(product._id)).stock, 1);
  });
});

describe('per-customer coupon limits', () => {
  const coupon = (overrides = {}) =>
    Coupon.create({
      code: 'ONCEEACH',
      discountType: 'fixed',
      discountValue: 100,
      validUntil: new Date(Date.now() + 86400000),
      usageLimitPerUser: 1,
      ...overrides,
    });

  it('lets each customer use a once-per-customer coupon once, in quote, validate and order', async () => {
    await coupon();
    const alice = await createUser();
    const bob = await createUser();
    const product = await createProduct({ price: 1000, stock: 10 });
    assert.equal((await place(alice, [line(product)], { couponCode: 'ONCEEACH' })).status, 201);

    const again = await place(alice, [line(product)], { couponCode: 'ONCEEACH' });
    assert.equal(again.status, 400);
    assert.match(again.body.message, /already used/);
    const quote = await api(app, alice.token).post('/api/orders/quote').send({ items: [line(product)], couponCode: 'ONCEEACH' });
    assert.equal(quote.status, 400);
    const validate = await api(app, alice.token).post('/api/coupons/validate').send({ code: 'ONCEEACH', orderAmount: 1000 });
    assert.equal(validate.status, 400);

    assert.equal((await place(bob, [line(product)], { couponCode: 'ONCEEACH' })).status, 201, 'another customer still can');
    assert.equal((await Coupon.findOne({ code: 'ONCEEACH' })).usedCount, 2);
  });

  it('holds when one customer places two orders at the same moment', async () => {
    await coupon();
    const alice = await createUser();
    const product = await createProduct({ price: 1000, stock: 10 });
    const results = await Promise.all([
      place(alice, [line(product)], { couponCode: 'ONCEEACH' }),
      place(alice, [line(product)], { couponCode: 'ONCEEACH' }),
    ]);
    assert.equal(await Order.countDocuments({ couponCode: 'ONCEEACH' }), 1);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 400]);
    assert.equal((await Coupon.findOne({ code: 'ONCEEACH' })).usedCount, 1);
    assert.equal((await Product.findById(product._id)).stock, 9, 'the refused order gave its stock back');
  });

  it('gives the customer their use back when the order is cancelled', async () => {
    await coupon();
    const admin = await createUser({ role: 'admin' });
    const alice = await createUser();
    const product = await createProduct({ price: 1000, stock: 10 });
    const first = await place(alice, [line(product)], { couponCode: 'ONCEEACH' });
    const orderId = first.body.data.order._id;
    assert.equal((await api(app, admin.token).put(`/api/orders/${orderId}/status`).send({ status: 'cancelled' })).status, 200);
    assert.equal((await place(alice, [line(product)], { couponCode: 'ONCEEACH' })).status, 201);
  });

  it('counts uses made before a per-customer limit was set', async () => {
    await coupon({ usageLimitPerUser: undefined });
    const alice = await createUser();
    const product = await createProduct({ price: 1000, stock: 10 });
    assert.equal((await place(alice, [line(product)], { couponCode: 'ONCEEACH' })).status, 201);
    await Coupon.updateOne({ code: 'ONCEEACH' }, { usageLimitPerUser: 1 });
    assert.equal((await place(alice, [line(product)], { couponCode: 'ONCEEACH' })).status, 400);
  });

  it('is set and cleared from the admin coupon form', async () => {
    const admin = await createUser({ role: 'admin' });
    const created = await api(app, admin.token).post('/api/coupons').send({
      code: 'WELCOME',
      discountType: 'percentage',
      discountValue: 10,
      validUntil: new Date(Date.now() + 86400000).toISOString(),
      usageLimitPerUser: 1,
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.data.usageLimitPerUser, 1);
    const cleared = await api(app, admin.token).put(`/api/coupons/${created.body.data._id}`).send({ usageLimitPerUser: null });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.data.usageLimitPerUser, null);
    const bad = await api(app, admin.token).put(`/api/coupons/${created.body.data._id}`).send({ usageLimitPerUser: 0 });
    assert.equal(bad.status, 400);
  });
});

describe('unpaid online orders are never sent', () => {
  it('refuses to confirm, process, ship or track an online order whose payment is not confirmed', async () => {
    const staff = await createUser({ role: 'staff' });
    const buyer = await createUser();
    const product = await createProduct({ stock: 5 });
    const order = (await place(buyer, [line(product)], { paymentMethod: 'razorpay' })).body.data.order;

    for (const status of ['confirmed', 'processing', 'shipped']) {
      const res = await api(app, staff.token).put(`/api/orders/${order._id}/status`).send({ status });
      assert.equal(res.status, 409, status);
    }
    const tracking = await api(app, staff.token)
      .put(`/api/orders/${order._id}/tracking`)
      .send({ trackingNumber: 'TRK1', courier: 'Delhivery' });
    assert.equal(tracking.status, 409);
    assert.equal((await Order.findById(order._id)).orderStatus, 'pending');

    // Cancelling an unpaid order is allowed
    assert.equal((await api(app, staff.token).put(`/api/orders/${order._id}/status`).send({ status: 'cancelled' })).status, 200);
  });

  it('sends a paid online order as usual, and COD orders before payment', async () => {
    const staff = await createUser({ role: 'staff' });
    const buyer = await createUser();
    const product = await createProduct({ stock: 5 });
    const online = (await place(buyer, [line(product)], { paymentMethod: 'razorpay' })).body.data.order;
    await Order.updateOne({ _id: online._id }, { paymentStatus: 'completed' });
    assert.equal((await api(app, staff.token).put(`/api/orders/${online._id}/status`).send({ status: 'confirmed' })).status, 200);
    const cod = (await place(buyer, [line(product)])).body.data.order;
    assert.equal((await api(app, staff.token).put(`/api/orders/${cod._id}/status`).send({ status: 'shipped' })).status, 200);
  });

  it("lets only an admin set an online payment's status by hand, and records who did", async () => {
    const admin = await createUser({ role: 'admin' });
    const staff = await createUser({ role: 'staff' });
    const buyer = await createUser();
    const product = await createProduct({ stock: 5 });
    const order = (await place(buyer, [line(product)], { paymentMethod: 'razorpay' })).body.data.order;
    const byStaff = await api(app, staff.token).put(`/api/orders/${order._id}/payment`).send({ paymentStatus: 'completed' });
    assert.equal(byStaff.status, 403);
    const byAdmin = await api(app, admin.token).put(`/api/orders/${order._id}/payment`).send({ paymentStatus: 'completed' });
    assert.equal(byAdmin.status, 200);
    const stored = await Order.findById(order._id);
    assert.equal(stored.paymentStatus, 'completed');
    assert.ok(stored.paidAt);
    assert.match(stored.statusHistory.at(-1).note, new RegExp(`admin ${admin.user._id}`));
  });
});

describe('order volume limits', () => {
  it('holds at most 5 unconfirmed, unpaid orders per customer', async () => {
    const buyer = await createUser();
    const product = await createProduct({ stock: 50 });
    for (let i = 0; i < 5; i++) assert.equal((await place(buyer, [line(product)])).status, 201);
    const sixth = await place(buyer, [line(product)]);
    assert.equal(sixth.status, 429);
    assert.equal((await Product.findById(product._id)).stock, 45);
  });

  it('holds the cap when many orders arrive at the same moment', async () => {
    const buyer = await createUser();
    const product = await createProduct({ stock: 50 });
    const results = await Promise.all(Array.from({ length: 8 }, () => place(buyer, [line(product)])));
    const created = results.filter((r) => r.status === 201).length;
    assert.ok(created <= 5, `${created} orders created`);
    assert.equal(results.filter((r) => r.status === 429).length, 8 - created);
    assert.equal(await Order.countDocuments({ user: buyer.user._id }), created);
    assert.equal((await Product.findById(product._id)).stock, 50 - created, 'refused orders gave their stock back');
  });

  it('takes at most 10 orders an hour from one customer', async () => {
    const admin = await createUser({ role: 'admin' });
    const buyer = await createUser();
    const product = await createProduct({ stock: 50 });
    const statuses = [];
    for (let i = 0; i < 11; i++) {
      const res = await place(buyer, [line(product)]);
      statuses.push(res.status);
      // Confirm each, so the open-order cap is not what stops them
      if (res.status === 201) {
        await api(app, admin.token).put(`/api/orders/${res.body.data.order._id}/status`).send({ status: 'confirmed' });
      }
    }
    assert.equal(statuses.filter((s) => s === 201).length, 10);
    assert.equal(statuses[10], 429);
  });
});

describe('Razorpay webhook: currency, failures and refunds', () => {
  const signature = (raw) => crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(raw).digest('hex');
  const send = (body) => {
    const raw = JSON.stringify(body);
    return request(app)
      .post('/api/payment/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', signature(raw))
      .send(raw);
  };

  const startedPayment = async () => {
    const buyer = await createUser();
    const product = await createProduct({ price: 1500, stock: 5 });
    const order = (await place(buyer, [line(product)], { paymentMethod: 'razorpay' })).body.data.order;
    const created = await api(app, buyer.token).post('/api/payment/create-order').send({ orderId: order._id });
    assert.equal(created.status, 200);
    return { order, razorpayOrderId: created.body.data.id, amount: created.body.data.amount };
  };

  it('does not mark an order paid for the right amount in another currency', async () => {
    const { order, razorpayOrderId, amount } = await startedPayment();
    const res = await send({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_usd', order_id: razorpayOrderId, amount, currency: 'USD', status: 'captured' } } },
    });
    assert.equal(res.status, 200);
    assert.equal((await Order.findById(order._id)).paymentStatus, 'pending');
  });

  it('records why a payment attempt failed, leaving the order payable', async () => {
    const { order, razorpayOrderId } = await startedPayment();
    await send({
      event: 'payment.failed',
      payload: { payment: { entity: { id: 'pay_f', order_id: razorpayOrderId, error_description: 'Card declined' } } },
    });
    const stored = await Order.findById(order._id);
    assert.equal(stored.paymentStatus, 'pending');
    assert.equal(stored.paymentDetails.lastFailureReason, 'Card declined');
  });

  it('records each refund once and marks the order refunded when the whole payment is returned', async () => {
    const { order, razorpayOrderId, amount } = await startedPayment();
    await send({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_ok', order_id: razorpayOrderId, amount, currency: 'INR', status: 'captured' } } },
    });
    assert.equal((await Order.findById(order._id)).paymentStatus, 'completed');

    const refund = (id, refundAmount) => ({
      event: 'refund.processed',
      payload: { refund: { entity: { id, payment_id: 'pay_ok', amount: refundAmount, status: 'processed' } } },
    });
    await send(refund('rfnd_1', 50000));
    await send(refund('rfnd_1', 50000)); // Razorpay retries: recorded once
    let stored = await Order.findById(order._id);
    assert.equal(stored.refunds.length, 1);
    assert.equal(stored.refundedAmount, 50000);
    assert.equal(stored.paymentStatus, 'completed', 'a partial refund keeps the order paid');

    await send(refund('rfnd_2', amount - 50000));
    stored = await Order.findById(order._id);
    assert.equal(stored.refundedAmount, amount);
    assert.equal(stored.paymentStatus, 'refunded');
  });

  it('matches a refund that arrives before its payment by the Razorpay order id, and then never marks the order paid', async () => {
    const { order, razorpayOrderId, amount } = await startedPayment();
    const res = await send({
      event: 'refund.processed',
      payload: {
        refund: { entity: { id: 'rfnd_early', payment_id: 'pay_late', amount, status: 'processed' } },
        payment: { entity: { id: 'pay_late', order_id: razorpayOrderId, amount, currency: 'INR' } },
      },
    });
    assert.equal(res.status, 200);
    let stored = await Order.findById(order._id);
    assert.equal(stored.refunds.length, 1);
    assert.equal(stored.paymentStatus, 'refunded', 'the whole payment came back');
    await send({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_late', order_id: razorpayOrderId, amount, currency: 'INR', status: 'captured' } } },
    });
    stored = await Order.findById(order._id);
    assert.equal(stored.paymentStatus, 'refunded', 'a refunded payment does not make the order paid');
  });

  it('answers 503 to a refund that matches no order yet, so Razorpay delivers it again', async () => {
    const res = await send({
      event: 'refund.processed',
      payload: { refund: { entity: { id: 'rfnd_x', payment_id: 'pay_unknown', amount: 100, status: 'processed' } } },
    });
    assert.equal(res.status, 503);
  });

  it('a replayed refund event puts back a status a crash left out', async () => {
    const { order, razorpayOrderId, amount } = await startedPayment();
    await Order.updateOne(
      { _id: order._id },
      {
        paymentStatus: 'completed',
        'paymentDetails.razorpayPaymentId': 'pay_c',
        refunds: [{ refundId: 'rfnd_c', amount }],
        refundedAmount: amount,
      }
    );
    assert.ok(razorpayOrderId);
    const res = await send({
      event: 'refund.processed',
      payload: { refund: { entity: { id: 'rfnd_c', payment_id: 'pay_c', amount, status: 'processed' } } },
    });
    assert.equal(res.status, 200);
    const stored = await Order.findById(order._id);
    assert.equal(stored.paymentStatus, 'refunded');
    assert.equal(stored.refunds.length, 1);
  });

  it('ignores a refund event with a forged signature', async () => {
    const raw = JSON.stringify({ event: 'refund.processed', payload: { refund: { entity: { id: 'r', payment_id: 'p', amount: 1 } } } });
    const res = await request(app)
      .post('/api/payment/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', signature(`${raw}x`))
      .send(raw);
    assert.equal(res.status, 400);
  });
});
