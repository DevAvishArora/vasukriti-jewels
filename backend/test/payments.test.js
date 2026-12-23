const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const {
  startTestApp,
  stopTestApp,
  resetDb,
  api,
  createUser,
  createProduct,
  orderBody,
} = require('./helpers/setup');

const Order = require('../src/models/Order');
const { setRazorpayClient } = require('../src/controllers/paymentController');

let app;
let razorpayCalls;
// What the stubbed Razorpay says about a payment id; unknown ids are captured for the stored order
let paymentOverrides;

before(async () => {
  app = await startTestApp();
});
after(async () => {
  setRazorpayClient(null);
  await stopTestApp();
});
beforeEach(async () => {
  await resetDb();
  razorpayCalls = [];
  paymentOverrides = {};
  // Stub of the Razorpay SDK: records what the controller asked for, never calls Razorpay
  setRazorpayClient({
    orders: {
      create: async (options) => {
        razorpayCalls.push(options);
        return { id: `order_test${razorpayCalls.length}`, ...options };
      },
    },
    payments: {
      fetch: async (paymentId) => {
        const override = paymentOverrides[paymentId] || {};
        const order = await Order.findOne({ 'paymentDetails.razorpayOrderId': override.order_id || { $exists: true } })
          .sort({ createdAt: -1 })
          .lean();
        return {
          id: paymentId,
          order_id: order?.paymentDetails.razorpayOrderId,
          amount: order?.paymentDetails.razorpayAmount,
          currency: 'INR',
          status: 'captured',
          ...override,
        };
      },
    },
  });
});

const sign = (razorpayOrderId, paymentId, secret = process.env.RAZORPAY_KEY_SECRET) =>
  crypto.createHmac('sha256', secret).update(`${razorpayOrderId}|${paymentId}`).digest('hex');

/** Places a Razorpay order for a fresh customer, as checkout does. */
const placeRazorpayOrder = async (price = 1500) => {
  const buyer = await createUser();
  const product = await createProduct({ price, stock: 5 });
  const res = await api(app, buyer.token)
    .post('/api/orders')
    .send(orderBody([{ product: product._id.toString(), quantity: 1 }], { paymentMethod: 'razorpay' }));
  assert.equal(res.status, 201);
  return { buyer, order: res.body.data.order };
};

describe('BE-01 create-order', () => {
  it('charges the order total from the database, ignoring the amount sent', async () => {
    const { buyer, order } = await placeRazorpayOrder(1500);

    const res = await api(app, buyer.token)
      .post('/api/payment/create-order')
      .send({ orderId: order._id, amount: 1, currency: 'USD' });

    assert.equal(res.status, 200);
    assert.equal(res.body.data.amount, Math.round(order.totalAmount * 100)); // 1500 + 200 shipping
    assert.equal(res.body.data.amount, 170000);
    assert.equal(res.body.data.currency, 'INR');
    assert.equal(res.body.keyId, process.env.RAZORPAY_KEY_ID);
    assert.equal(razorpayCalls.length, 1);
    assert.equal(razorpayCalls[0].amount, 170000);
    assert.equal(razorpayCalls[0].payment_capture, 1);

    const stored = await Order.findById(order._id).lean();
    assert.equal(stored.paymentDetails.razorpayOrderId, res.body.data.id);
  });

  it('accepts the current frontend body (receipt = orderNumber) and reuses the Razorpay order', async () => {
    const { buyer, order } = await placeRazorpayOrder();

    const first = await api(app, buyer.token)
      .post('/api/payment/create-order')
      .send({ amount: 1, currency: 'INR', receipt: order.orderNumber });
    const second = await api(app, buyer.token)
      .post('/api/payment/create-order')
      .send({ orderId: order._id });

    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(second.body.data.id, first.body.data.id);
    assert.equal(razorpayCalls.length, 1);
  });

  it("refuses another customer's order and does not call Razorpay", async () => {
    const { order } = await placeRazorpayOrder();
    const stranger = await createUser();

    const res = await api(app, stranger.token).post('/api/payment/create-order').send({ orderId: order._id });

    assert.equal(res.status, 403);
    assert.equal(razorpayCalls.length, 0);
  });

  it('refuses a COD order, a paid order and a missing order reference', async () => {
    const buyer = await createUser();
    const product = await createProduct();
    const cod = await api(app, buyer.token)
      .post('/api/orders')
      .send(orderBody([{ product: product._id.toString(), quantity: 1 }]));
    const { buyer: payer, order: paid } = await placeRazorpayOrder();
    await Order.updateOne({ _id: paid._id }, { paymentStatus: 'completed' });

    const codRes = await api(app, buyer.token).post('/api/payment/create-order').send({ orderId: cod.body.data.order._id });
    const paidRes = await api(app, payer.token).post('/api/payment/create-order').send({ orderId: paid._id });
    const noRef = await api(app, payer.token).post('/api/payment/create-order').send({ amount: 500 });

    assert.equal(codRes.status, 400);
    assert.equal(paidRes.status, 400);
    assert.equal(noRef.status, 400);
    assert.equal(razorpayCalls.length, 0);
  });
});

describe('BE-01 verify', () => {
  const startPayment = async () => {
    const { buyer, order } = await placeRazorpayOrder();
    const res = await api(app, buyer.token).post('/api/payment/create-order').send({ orderId: order._id });
    assert.equal(res.status, 200);
    return { buyer, order, razorpayOrderId: res.body.data.id };
  };

  it('marks the order paid for a valid signature on its own Razorpay order', async () => {
    const { buyer, order, razorpayOrderId } = await startPayment();
    const paymentId = 'pay_test123';

    const res = await api(app, buyer.token).post('/api/payment/verify').send({
      razorpay_order_id: razorpayOrderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: sign(razorpayOrderId, paymentId),
      orderId: order._id,
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.data.paymentStatus, 'completed');
    const stored = await Order.findById(order._id).lean();
    assert.equal(stored.paymentStatus, 'completed');
    assert.ok(stored.paidAt instanceof Date);
    assert.equal(stored.paymentDetails.razorpayPaymentId, paymentId);
    assert.equal(stored.paymentDetails.confirmedBy, 'checkout');

    // A retried verify of the same payment is answered 200 again
    const retry = await api(app, buyer.token).post('/api/payment/verify').send({
      razorpay_order_id: razorpayOrderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: sign(razorpayOrderId, paymentId),
      orderId: order._id,
    });
    assert.equal(retry.status, 200);
  });

  it('refuses a bad signature and leaves the order unpaid', async () => {
    const { buyer, order, razorpayOrderId } = await startPayment();

    const res = await api(app, buyer.token).post('/api/payment/verify').send({
      razorpay_order_id: razorpayOrderId,
      razorpay_payment_id: 'pay_test123',
      razorpay_signature: sign(razorpayOrderId, 'pay_test123', 'wrong-secret'),
      orderId: order._id,
    });

    assert.equal(res.status, 400);
    assert.equal(res.body.message, 'Invalid payment signature');
    assert.equal((await Order.findById(order._id).lean()).paymentStatus, 'pending');
  });

  it('refuses a validly signed payment for a different Razorpay order', async () => {
    const { buyer, order } = await startPayment();
    // e.g. a ₹1 Razorpay order the attacker created and paid themselves
    const otherRazorpayOrder = 'order_attacker1';
    const paymentId = 'pay_cheap1';

    const res = await api(app, buyer.token).post('/api/payment/verify').send({
      razorpay_order_id: otherRazorpayOrder,
      razorpay_payment_id: paymentId,
      razorpay_signature: sign(otherRazorpayOrder, paymentId),
      orderId: order._id,
    });

    assert.equal(res.status, 400);
    assert.equal(res.body.message, 'Payment does not belong to this order');
    assert.equal((await Order.findById(order._id).lean()).paymentStatus, 'pending');
  });

  it("refuses to verify another customer's order", async () => {
    const { order, razorpayOrderId } = await startPayment();
    const stranger = await createUser();

    const res = await api(app, stranger.token).post('/api/payment/verify').send({
      razorpay_order_id: razorpayOrderId,
      razorpay_payment_id: 'pay_x',
      razorpay_signature: sign(razorpayOrderId, 'pay_x'),
      orderId: order._id,
    });

    assert.equal(res.status, 403);
    assert.equal((await Order.findById(order._id).lean()).paymentStatus, 'pending');
  });

  const verifyBody = (order, razorpayOrderId, paymentId) => ({
    razorpay_order_id: razorpayOrderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: sign(razorpayOrderId, paymentId),
    orderId: order._id,
  });

  it('leaves the order pending while Razorpay has only authorized the payment', async () => {
    const { buyer, order, razorpayOrderId } = await startPayment();
    paymentOverrides.pay_auth = { status: 'authorized' };

    const res = await api(app, buyer.token).post('/api/payment/verify').send(verifyBody(order, razorpayOrderId, 'pay_auth'));

    assert.equal(res.status, 202);
    assert.equal(res.body.data.paymentStatus, 'pending');
    assert.equal((await Order.findById(order._id).lean()).paymentStatus, 'pending');
  });

  it('refuses a payment whose amount or currency differs from the order', async () => {
    const { buyer, order, razorpayOrderId } = await startPayment();
    paymentOverrides.pay_small = { amount: 100 };
    paymentOverrides.pay_usd = { currency: 'USD' };

    const small = await api(app, buyer.token).post('/api/payment/verify').send(verifyBody(order, razorpayOrderId, 'pay_small'));
    const usd = await api(app, buyer.token).post('/api/payment/verify').send(verifyBody(order, razorpayOrderId, 'pay_usd'));

    assert.equal(small.status, 400);
    assert.equal(usd.status, 400);
    assert.equal((await Order.findById(order._id).lean()).paymentStatus, 'pending');
  });

  it('never marks a refunded order paid again when verify is replayed', async () => {
    const { buyer, order, razorpayOrderId } = await startPayment();
    const body = verifyBody(order, razorpayOrderId, 'pay_once');
    await api(app, buyer.token).post('/api/payment/verify').send(body).expect(200);
    await Order.updateOne({ _id: order._id }, { paymentStatus: 'refunded' });

    const replay = await api(app, buyer.token).post('/api/payment/verify').send(body);

    assert.equal(replay.status, 409);
    assert.equal((await Order.findById(order._id).lean()).paymentStatus, 'refunded');
  });

  it('records a payment for a cancelled order for refund instead of marking it paid', async () => {
    const { buyer, order, razorpayOrderId } = await startPayment();
    await Order.updateOne({ _id: order._id }, { orderStatus: 'cancelled' });

    const res = await api(app, buyer.token).post('/api/payment/verify').send(verifyBody(order, razorpayOrderId, 'pay_late'));

    assert.equal(res.status, 409);
    const stored = await Order.findById(order._id).lean();
    assert.equal(stored.paymentStatus, 'pending');
    assert.equal(stored.orderStatus, 'cancelled');
    assert.equal(stored.refundRequired, true);
    assert.equal(stored.paymentDetails.razorpayPaymentId, 'pay_late');
  });
});

describe('BE-21 payment status', () => {
  it("answers 404 for another customer's order and 400 for a bad id", async () => {
    const { buyer, order } = await placeRazorpayOrder();
    const stranger = await createUser();

    const own = await api(app, buyer.token).get(`/api/payment/status/${order._id}`);
    const foreign = await api(app, stranger.token).get(`/api/payment/status/${order._id}`);
    const badId = await api(app, buyer.token).get('/api/payment/status/not-an-id');

    assert.equal(own.status, 200);
    assert.equal(own.body.data.paymentStatus, 'pending');
    assert.equal(foreign.status, 404);
    assert.equal(badId.status, 400);
  });
});

describe('BE-01 webhook', () => {
  const webhookSignature = (raw) =>
    crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(raw).digest('hex');

  const capturedEvent = (razorpayOrderId, amount) =>
    // Spacing and key order differ from JSON.stringify: the signature is over these exact bytes
    `{ "event": "payment.captured",  "payload": { "payment": { "entity": { "id": "pay_hook1", "order_id": "${razorpayOrderId}", "amount": ${amount}, "currency": "INR", "status": "captured" } } } }`;

  const sendWebhook = (raw, signature) =>
    request(app)
      .post('/api/payment/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', signature)
      .send(raw);

  it('marks the order paid once from a correctly signed payment.captured', async () => {
    const { buyer, order } = await placeRazorpayOrder();
    const created = await api(app, buyer.token).post('/api/payment/create-order').send({ orderId: order._id });
    const raw = capturedEvent(created.body.data.id, created.body.data.amount);

    const first = await sendWebhook(raw, webhookSignature(raw));
    const again = await sendWebhook(raw, webhookSignature(raw));

    assert.equal(first.status, 200);
    assert.equal(again.status, 200);
    const stored = await Order.findById(order._id).lean();
    assert.equal(stored.paymentStatus, 'completed');
    assert.equal(stored.paymentDetails.confirmedBy, 'webhook');
  });

  it('refuses a bad signature and ignores an amount that does not match', async () => {
    const { buyer, order } = await placeRazorpayOrder();
    const created = await api(app, buyer.token).post('/api/payment/create-order').send({ orderId: order._id });

    const raw = capturedEvent(created.body.data.id, created.body.data.amount);
    const forged = await sendWebhook(raw, webhookSignature(`${raw} `));
    assert.equal(forged.status, 400);

    const cheap = capturedEvent(created.body.data.id, 100);
    const wrongAmount = await sendWebhook(cheap, webhookSignature(cheap));
    assert.equal(wrongAmount.status, 200);

    assert.equal((await Order.findById(order._id).lean()).paymentStatus, 'pending');
  });

  it('does not re-mark a refunded order paid, and flags a cancelled order for refund', async () => {
    const refunded = await placeRazorpayOrder();
    const created = await api(app, refunded.buyer.token)
      .post('/api/payment/create-order')
      .send({ orderId: refunded.order._id });
    await Order.updateOne({ _id: refunded.order._id }, { paymentStatus: 'refunded' });
    const raw = capturedEvent(created.body.data.id, created.body.data.amount);
    assert.equal((await sendWebhook(raw, webhookSignature(raw))).status, 200);
    assert.equal((await Order.findById(refunded.order._id).lean()).paymentStatus, 'refunded');

    const cancelled = await placeRazorpayOrder();
    const started = await api(app, cancelled.buyer.token)
      .post('/api/payment/create-order')
      .send({ orderId: cancelled.order._id });
    await Order.updateOne({ _id: cancelled.order._id }, { orderStatus: 'cancelled' });
    const late = capturedEvent(started.body.data.id, started.body.data.amount);
    assert.equal((await sendWebhook(late, webhookSignature(late))).status, 200);
    const stored = await Order.findById(cancelled.order._id).lean();
    assert.equal(stored.paymentStatus, 'pending');
    assert.equal(stored.refundRequired, true);
  });
});
