/**
 * Shiprocket: the API client (token, retries, errors), the admin's shipment flow (create, choose a
 * courier, AWB, pickup, label, manifest; partial failure and Resume without repeating a step),
 * the tracking webhook (token, idempotency, status mapping, unknown AWBs), Refresh tracking, the
 * shoppers' delivery check (cache, fallback) and the order re-check, cancelling, the customer
 * views, and the shop working exactly as before when Shiprocket is not set up.
 *
 * Shiprocket is always the fake in helpers/fakeShiprocket.js: no test reaches the real API.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, stopTestApp, resetDb, api, createUser, createProduct, orderBody } = require('./helpers/setup');
const { createFakeShiprocket, NOT_SERVICEABLE_PIN, NO_COD_PIN, WALLET_LOW_ONCE_PIN } = require('./helpers/fakeShiprocket');

const Order = require('../src/models/Order');
const Product = require('../src/models/Product');
const Settings = require('../src/models/Settings');
const logger = require('../src/utils/logger');
const sr = require('../src/utils/shiprocket');
const { resetDeliveryCheckForTests } = require('../src/utils/deliveryCheck');
const { parseShiprocketDate, indianMobile } = require('../src/utils/shipments');
const { webhookTokenMatches } = require('../src/controllers/shippingController');

const WEBHOOK_TOKEN = 'test-webhook-token-0123456789abcdef';
const CONFIG = {
  SHIPROCKET_EMAIL: 'api-user@shop.test',
  SHIPROCKET_PASSWORD: 'fake-api-password',
  SHIPROCKET_PICKUP_LOCATION: 'Home',
  SHIPROCKET_PICKUP_PINCODE: '302001',
  SHIPROCKET_WEBHOOK_TOKEN: WEBHOOK_TOKEN,
};

let app;
let fake;
let admin;
let staff;
let customer;
let logLines;
const originalLog = {};

const configure = () => Object.assign(process.env, CONFIG);
const unconfigure = () => {
  for (const key of Object.keys(CONFIG)) delete process.env[key];
};

before(async () => {
  app = await startTestApp();
  for (const level of ['error', 'warn', 'info']) {
    originalLog[level] = logger[level];
    logger[level] = (...args) => {
      logLines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    };
  }
});
after(async () => {
  Object.assign(logger, originalLog);
  sr.setShiprocketFetch(null);
  unconfigure();
  await stopTestApp();
});

beforeEach(async () => {
  await resetDb();
  logLines = [];
  fake = createFakeShiprocket();
  sr.setShiprocketFetch(fake.fetch);
  sr.resetShiprocketForTests();
  resetDeliveryCheckForTests();
  configure();
  admin = await createUser({ role: 'admin' });
  staff = await createUser({ role: 'staff' });
  customer = await createUser();
});

/** A COD order placed through the API by the customer, to `pincode`. */
const placeCodOrder = async ({ pincode = '110001', quantity = 1, product } = {}) => {
  const piece = product || (await createProduct({ price: 1200, stock: 5, weight: 40 }));
  const body = orderBody([{ product: piece._id.toString(), quantity }]);
  body.shippingAddress.pincode = pincode;
  body.shippingAddress.phone = '9876543210';
  const res = await api(app, customer.token).post('/api/orders').send(body);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { order: res.body.data.order, product: piece };
};

const shipAll = async (orderId, courierId) => {
  const started = await api(app, staff.token).post(`/api/shipping/orders/${orderId}/shipment`).send({});
  assert.equal(started.status, 201, JSON.stringify(started.body));
  const done = await api(app, staff.token).post(`/api/shipping/orders/${orderId}/shipment/continue`).send(courierId ? { courierId } : {});
  assert.equal(done.status, 200, JSON.stringify(done.body));
  return done.body.data.order;
};

const webhook = (body, token = WEBHOOK_TOKEN, header = 'x-api-key') => {
  const req = api(app).post('/api/shipping/webhook');
  if (token !== null) req.set(header, token);
  return req.send(body);
};

const scan = (date, code, label, location = 'Jaipur Hub') => ({ date, status: 'x', activity: label, location, 'sr-status': code, 'sr-status-label': label });

const trackingEvent = (awb, code, label, date, extra = {}) => ({
  awb,
  courier_name: 'Delhivery Surface',
  current_status: label,
  current_status_id: 99,
  shipment_status: label,
  shipment_status_id: code,
  current_timestamp: '26 12 2026 18:00:00',
  order_id: 'VKJ-x',
  sr_order_id: 1,
  etd: '2026-12-30 00:00:00',
  scans: [scan(date, code, label)],
  date,
  is_return: 0,
  delivered_date: '',
  undelivered_reason: '',
  pickup_exception_reason: '',
  ...extra,
});

describe('Shiprocket not set up: the shop works as before', () => {
  beforeEach(unconfigure);

  it('offers no shipment, no PIN check and takes orders to any PIN code without asking anyone', async () => {
    assert.equal(sr.isShiprocketConfigured(), false);
    const settings = await api(app).get('/api/settings/public');
    assert.equal(settings.body.data.deliveryCheck, false);

    const { order } = await placeCodOrder({ pincode: NOT_SERVICEABLE_PIN });
    assert.equal(order.orderStatus, 'pending');

    const start = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment`).send({});
    assert.equal(start.status, 409);
    assert.match(start.body.message, /not set up/);

    const check = await api(app).post('/api/shipping/serviceability').send({ pincode: NOT_SERVICEABLE_PIN });
    assert.equal(check.status, 200);
    assert.equal(check.body.data.configured, false);
    assert.equal(check.body.data.source, 'settings');
    assert.equal(check.body.data.serviceable, null);

    const status = await api(app, staff.token).get('/api/shipping/status');
    assert.deepEqual(status.body.data, { configured: false, webhookConfigured: false, autoCreate: false });

    // The manual tracking form still ships the order, as before
    await api(app, admin.token).put(`/api/orders/${order._id}/status`).send({ status: 'processing' });
    const tracked = await api(app, admin.token).put(`/api/orders/${order._id}/tracking`).send({ trackingNumber: 'IP123', courier: 'India Post' });
    assert.equal(tracked.status, 200);
    assert.equal(tracked.body.data.order.orderStatus, 'shipped');

    // The customer sees the hand-entered courier and number
    const mine = await api(app, customer.token).get(`/api/orders/${order._id}`);
    assert.deepEqual(
      { courierName: mine.body.data.order.tracking.courierName, awb: mine.body.data.order.tracking.awb, trackUrl: mine.body.data.order.tracking.trackUrl },
      { courierName: 'India Post', awb: 'IP123', trackUrl: null }
    );
    assert.equal(fake.calls.length, 0, 'Shiprocket was never called');
  });

  it('the webhook answers 404 while no token is set', async () => {
    const res = await webhook(trackingEvent('X1', 7, 'DELIVERED', '2026-12-26 10:00:00'));
    assert.equal(res.status, 404);
  });
});

describe('Shiprocket client', () => {
  it('signs in once and reuses the token; renews it once on a 401 and repeats the call', async () => {
    const { order } = await placeCodOrder();
    await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment`).send({});
    assert.equal(fake.callsTo('login').length, 1);
    fake.expireTokens();
    const couriers = await api(app, staff.token).get(`/api/shipping/orders/${order._id}/couriers`);
    assert.equal(couriers.status, 200);
    assert.equal(fake.callsTo('login').length, 2, 'signed in again after the 401');
    assert.ok(fake.calls.filter((c) => c.operation !== 'login').every((c) => c.auth?.startsWith('Bearer fake-sr-token-')));
  });

  it('a refused sign-in is reported clearly and not retried for a few minutes (Shiprocket locks repeated failures)', async () => {
    process.env.SHIPROCKET_PASSWORD = 'wrong-password';
    const { order } = await placeCodOrder();
    const first = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment`).send({});
    assert.equal(first.status, 502);
    assert.match(first.body.message, /SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD/);
    const again = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment`).send({});
    assert.equal(again.status, 502);
    assert.equal(fake.callsTo('login').length, 1, 'no second sign-in attempt');
    assert.equal(again.body.data.order.shipment.lastError.step, 'create');
  });

  it('retries a safe call after a network error, and maps Shiprocket faults to clear messages', async () => {
    const { order } = await placeCodOrder();
    fake.fail('create', 'network');
    const created = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment`).send({});
    assert.equal(created.status, 201);
    assert.equal(fake.callsTo('create').length, 2);
    assert.equal(fake.state.orders.size, 1, 'the retry sent the same order id: one Shiprocket order');

    fake.fail('serviceability', { status: 429, body: { message: 'Too Many Attempts.' } });
    const busy = await api(app, staff.token).get(`/api/shipping/orders/${order._id}/couriers`);
    assert.equal(busy.status, 503);
    assert.match(busy.body.message, /busy/);

    fake.fail('serviceability', { status: 403, body: { message: 'Unauthorized. You do not have permission for this action.' } });
    const forbidden = await api(app, staff.token).get(`/api/shipping/orders/${order._id}/couriers`);
    assert.equal(forbidden.status, 502);
    assert.match(forbidden.body.message, /Orders, Courier and Shipments modules/);
  });

  it('never logs the credentials, the token or the customer details', async () => {
    const { order } = await placeCodOrder();
    fake.fail('assign', { status: 422, body: { message: 'billing_phone 9876543210 is invalid' } });
    await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment`).send({});
    await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment/continue`).send({});
    process.env.SHIPROCKET_PASSWORD = 'another-wrong-one';
    sr.resetShiprocketForTests();
    await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment/refresh`).send({});
    const logs = logLines.join('\n');
    assert.ok(logLines.some((l) => /Shiprocket assign AWB failed: rejected/.test(l)));
    for (const secret of ['fake-api-password', 'another-wrong-one', 'fake-sr-token', '9876543210', '1 Test Street', WEBHOOK_TOKEN]) {
      assert.ok(!logs.includes(secret), `logs must not contain ${secret}`);
    }
  });

  it('reads Shiprocket dates as India time and phones as 10 digits', () => {
    assert.equal(parseShiprocketDate('2026-09-07 15:49:41').toISOString(), '2026-09-07T10:19:41.000Z');
    assert.equal(parseShiprocketDate('09 09 2026 16:13:13').toISOString(), '2026-09-09T10:43:13.000Z');
    assert.equal(parseShiprocketDate('Jul 01, 2024').toISOString(), '2024-06-30T18:30:00.000Z');
    assert.equal(parseShiprocketDate(''), null);
    assert.equal(indianMobile('+919876543210'), '9876543210');
    assert.equal(indianMobile('09876543210'), '9876543210');
    assert.equal(indianMobile('+447700900123'), null);
    assert.equal(webhookTokenMatches(WEBHOOK_TOKEN, WEBHOOK_TOKEN), true);
    assert.equal(webhookTokenMatches(`${WEBHOOK_TOKEN}x`, WEBHOOK_TOKEN), false);
    assert.equal(webhookTokenMatches(undefined, WEBHOOK_TOKEN), false);
  });
});

describe('creating a shipment', () => {
  it('creates the Shiprocket order, offers couriers, books the chosen one, pickup, label and manifest', async () => {
    const { order } = await placeCodOrder({ quantity: 2 });
    const started = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment`).send({});
    assert.equal(started.status, 201);
    assert.equal(started.body.data.order.shipment.step, 'created');
    assert.equal(started.body.data.defaultCourierId, 10, 'Shiprocket recommendation first');
    assert.deepEqual(
      started.body.data.couriers.map((c) => [c.id, c.rate, c.etaDays, c.cod]),
      [
        [20, 65, 5, true],
        [10, 72, 4, true],
        [30, 140, 2, true],
      ]
    );

    const payload = fake.callsTo('create')[0].body;
    assert.equal(payload.order_id, order.orderNumber);
    assert.equal(payload.payment_method, 'COD');
    assert.equal(payload.billing_phone, '9876543210');
    assert.equal(payload.pickup_location, 'Home');
    assert.equal(payload.order_items[0].units, 2);
    assert.equal(payload.order_items[0].selling_price, 1200);
    // What the courier collects is the order total
    assert.equal(payload.sub_total + payload.shipping_charges, order.totalAmount);
    // 2 x 40 g + 50 g packaging
    assert.equal(payload.weight, 0.13);
    assert.deepEqual([payload.length, payload.breadth, payload.height], [15, 12, 6]);

    const done = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment/continue`).send({ courierId: 20 });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const shipped = done.body.data.order;
    assert.equal(shipped.shipment.step, 'done');
    assert.equal(fake.callsTo('assign')[0].body.courier_id, 20);
    assert.equal(shipped.shipment.courierName, 'Xpressbees Surface');
    assert.match(shipped.shipment.awb, /^SRAWB/);
    assert.equal(shipped.trackingNumber, shipped.shipment.awb);
    assert.equal(shipped.courier, 'Xpressbees Surface');
    assert.match(shipped.shipment.labelUrl, /labels/);
    assert.match(shipped.shipment.manifestUrl, /manifests/);
    assert.equal(shipped.orderStatus, 'processing', 'pickup booked: the order is being processed, not yet shipped');
    assert.equal(shipped.statusHistory.at(-1).note, 'Shiprocket pickup booked with Xpressbees Surface');
  });

  it('a paid online order goes as Prepaid; an unpaid one and a cancelled one are refused without calling Shiprocket', async () => {
    const product = await createProduct({ price: 900 });
    const base = {
      user: customer.user._id,
      items: [{ product: product._id, name: product.name, price: 900, quantity: 1, subtotal: 900 }],
      shippingAddress: { fullName: 'Asha Rao', phone: '+919876543210', addressLine1: '2 Lake Road', city: 'Jaipur', state: 'Rajasthan', pincode: '302001' },
      subtotal: 900,
      totalAmount: 900,
    };
    const unpaid = await Order.create({ ...base, orderNumber: 'VKJ-UNPAID', paymentMethod: 'razorpay', paymentStatus: 'pending' });
    const refused = await api(app, staff.token).post(`/api/shipping/orders/${unpaid._id}/shipment`).send({});
    assert.equal(refused.status, 409);
    assert.match(refused.body.message, /payment is not confirmed/);

    const cancelled = await Order.create({ ...base, orderNumber: 'VKJ-CANCEL', paymentMethod: 'cod', orderStatus: 'cancelled' });
    const refusedCancelled = await api(app, staff.token).post(`/api/shipping/orders/${cancelled._id}/shipment`).send({});
    assert.equal(refusedCancelled.status, 409);
    assert.equal(fake.calls.length, 0);

    const paid = await Order.create({ ...base, orderNumber: 'VKJ-PAID', paymentMethod: 'razorpay', paymentStatus: 'completed' });
    await shipAll(paid._id);
    assert.equal(fake.callsTo('create')[0].body.payment_method, 'Prepaid');
  });

  it('a low wallet stops at the courier step; Resume books it without creating a second Shiprocket order', async () => {
    const { order } = await placeCodOrder({ pincode: WALLET_LOW_ONCE_PIN });
    await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment`).send({});
    const failed = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment/continue`).send({});
    assert.equal(failed.status, 422);
    assert.match(failed.body.message, /wallet balance is too low/);
    assert.equal(failed.body.data.order.shipment.step, 'created');
    assert.equal(failed.body.data.order.shipment.lastError.step, 'awb');

    const resumed = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment/continue`).send({});
    assert.equal(resumed.status, 200);
    assert.equal(resumed.body.data.order.shipment.step, 'done');
    assert.equal(resumed.body.data.order.shipment.lastError, undefined);
    assert.equal(fake.callsTo('create').length, 1);
    assert.equal(fake.state.orders.size, 1);
  });

  it('a courier booking that timed out but went through is read back, never booked twice', async () => {
    const { order } = await placeCodOrder();
    await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment`).send({});
    fake.fail('assign', 'booked-then-network');
    const done = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment/continue`).send({});
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(fake.callsTo('assign').length, 1);
    assert.equal(fake.callsTo('shipment').length, 1);
    assert.match(done.body.data.order.shipment.awb, /^SRAWB/);
  });

  it('a failed label resumes at the label: the pickup is not booked again', async () => {
    const { order } = await placeCodOrder();
    await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment`).send({});
    fake.fail('label', { status: 200, body: { label_created: 0, response: 'Please try again in 5 minutes.' } });
    const failed = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment/continue`).send({});
    assert.equal(failed.status, 422);
    assert.equal(failed.body.data.order.shipment.step, 'pickup_requested');
    assert.match(failed.body.message, /try again in 5 minutes/);
    const resumed = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment/continue`).send({});
    assert.equal(resumed.body.data.order.shipment.step, 'done');
    assert.equal(fake.callsTo('pickup').length, 1);
    assert.equal(fake.callsTo('assign').length, 1);
  });

  it('a manifest Shiprocket already made is printed instead', async () => {
    const { order } = await placeCodOrder();
    await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment`).send({});
    fake.fail('manifest', { status: 400, body: { message: 'Manifest already generated.', status_code: 400 } });
    const done = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment/continue`).send({});
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(fake.callsTo('print').length, 1);
    assert.match(done.body.data.order.shipment.manifestUrl, /manifests/);
  });

  it('two clicks at once: one runs, the other is told someone is working on it', async () => {
    const { order } = await placeCodOrder();
    await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment`).send({});
    const [a, b] = await Promise.all([
      api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment/continue`).send({}),
      api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment/continue`).send({}),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    assert.equal(fake.callsTo('assign').length, 1);
  });

  it('customers are refused the admin actions', async () => {
    const { order } = await placeCodOrder();
    const res = await api(app, customer.token).post(`/api/shipping/orders/${order._id}/shipment`).send({});
    assert.equal(res.status, 403);
  });
});

describe('tracking webhook', () => {
  const shippedOrder = async () => {
    const { order, product } = await placeCodOrder();
    const shipped = await shipAll(order._id);
    return { order: shipped, awb: shipped.shipment.awb, product };
  };

  it('needs the configured token (x-api-key or Authorization), and takes JSON only', async () => {
    const { awb } = await shippedOrder();
    const body = trackingEvent(awb, 42, 'PICKED UP', '2026-12-26 15:00:00');
    assert.equal((await webhook(body, null)).status, 401);
    assert.equal((await webhook(body, 'wrong-token-wrong-token-wrong')).status, 401);
    assert.equal((await webhook(body, WEBHOOK_TOKEN, 'Authorization')).status, 200);
    const form = await api(app).post('/api/shipping/webhook').set('x-api-key', WEBHOOK_TOKEN).type('form').send({ awb });
    assert.equal(form.status, 415);
  });

  it('moves the order picked up → shipped → out for delivery → delivered, with a timeline, never touching payment or prices', async () => {
    const { order, awb } = await shippedOrder();
    assert.equal((await webhook(trackingEvent(awb, 42, 'PICKED UP', '2026-12-26 15:00:00', { paymentStatus: 'completed', totalAmount: 1 }))).status, 200);
    let saved = await Order.findById(order._id);
    assert.equal(saved.orderStatus, 'shipped');
    assert.equal(saved.shipment.status, 'picked_up');

    await webhook(trackingEvent(awb, 18, 'IN TRANSIT', '2026-12-27 09:00:00'));
    await webhook(trackingEvent(awb, 17, 'OUT FOR DELIVERY', '2026-12-28 08:00:00'));
    await webhook(trackingEvent(awb, 7, 'DELIVERED', '2026-12-28 13:30:00', { delivered_date: '2026-12-28 13:30:00' }));
    saved = await Order.findById(order._id);
    assert.equal(saved.orderStatus, 'delivered');
    assert.equal(saved.deliveredAt.toISOString(), '2026-12-28T08:00:00.000Z');
    assert.equal(saved.paymentStatus, 'pending', 'COD cash is not marked collected by tracking');
    assert.equal(saved.totalAmount, order.totalAmount);
    assert.deepEqual(
      saved.statusHistory.slice(-2).map((h) => h.status),
      ['shipped', 'delivered']
    );
    assert.deepEqual(
      saved.shipment.timeline.map((e) => e.label),
      ['Courier booked', 'Picked up', 'In transit', 'Out for delivery', 'Delivered']
    );
    assert.equal(saved.estimatedDelivery.toISOString(), '2026-12-29T18:30:00.000Z');
  });

  it('is idempotent and ignores an older update arriving after a newer one', async () => {
    const { order, awb } = await shippedOrder();
    const delivered = trackingEvent(awb, 7, 'DELIVERED', '2026-12-28 13:30:00');
    await webhook(delivered);
    await webhook(delivered);
    await webhook(trackingEvent(awb, 18, 'IN TRANSIT', '2026-12-27 09:00:00'));
    const saved = await Order.findById(order._id);
    assert.equal(saved.orderStatus, 'delivered');
    assert.equal(saved.shipment.status, 'delivered');
    assert.equal(saved.statusHistory.filter((h) => h.status === 'delivered').length, 1);
    assert.equal(saved.shipment.timeline.filter((e) => e.code === 7).length, 1);
    assert.equal(saved.shipment.timeline.filter((e) => e.code === 18).length, 1, 'the late scan still joins the timeline');
  });

  it('answers 200 to an unknown AWB (and Shiprocket\'s test AWB), logging only its last 4 characters', async () => {
    const res = await webhook(trackingEvent('ZZ99887766', 7, 'DELIVERED', '2026-12-28 13:30:00'));
    assert.equal(res.status, 200);
    assert.equal(res.body.ignored, true);
    assert.ok(logLines.some((l) => l.includes('unknown AWB (ending 7766)')));
    assert.ok(!logLines.some((l) => l.includes('ZZ99887766')));
    assert.equal((await webhook({ awb: '123456', shipment_status_id: 7 })).status, 200);
  });

  it('flags a failed delivery, an RTO and a lost parcel for the admin; a returned parcel lets the admin cancel and restock', async () => {
    const { order, awb, product } = await shippedOrder();
    await webhook(trackingEvent(awb, 42, 'PICKED UP', '2026-12-26 15:00:00'));
    await webhook(trackingEvent(awb, 21, 'UNDELIVERED', '2026-12-27 15:00:00', { undelivered_reason: 'Customer not available' }));
    let saved = await Order.findById(order._id);
    assert.equal(saved.orderStatus, 'shipped');
    assert.match(saved.shipment.attention, /delivery attempt failed: Customer not available/i);

    // Shipped orders cannot be cancelled while the parcel is with the courier
    const early = await api(app, admin.token).put(`/api/orders/${order._id}/status`).send({ status: 'cancelled' });
    assert.equal(early.status, 400);

    await webhook(trackingEvent(awb, 9, 'RTO INITIATED', '2026-12-28 10:00:00'));
    saved = await Order.findById(order._id);
    assert.match(saved.shipment.attention, /coming back/);
    await webhook(trackingEvent(awb, 10, 'RTO DELIVERED', '2026-12-31 10:00:00'));
    saved = await Order.findById(order._id);
    assert.equal(saved.shipment.status, 'rto_delivered');
    const stockBefore = (await Product.findById(product._id)).stock;
    const cancel = await api(app, admin.token).put(`/api/orders/${order._id}/status`).send({ status: 'cancelled', note: 'Returned by the courier' });
    assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
    assert.equal((await Product.findById(product._id)).stock, stockBefore + 1);
    assert.equal(fake.callsTo('cancel').length, 0, 'nothing left to cancel at Shiprocket');
  });

  it('a lost parcel is flagged and the order left for the admin', async () => {
    const { order, awb } = await shippedOrder();
    await webhook(trackingEvent(awb, 42, 'PICKED UP', '2026-12-26 15:00:00'));
    await webhook(trackingEvent(awb, 12, 'LOST', '2026-12-29 15:00:00'));
    const saved = await Order.findById(order._id);
    assert.equal(saved.orderStatus, 'shipped');
    assert.equal(saved.shipment.status, 'lost');
    assert.match(saved.shipment.attention, /claim/);
  });
});

describe('courier free text', () => {
  it('customers get the shop\'s own words per status; phone numbers are hidden in every stored field', async () => {
    const { order } = await placeCodOrder();
    const shipped = await shipAll(order._id);
    const awb = shipped.shipment.awb;
    await webhook({
      ...trackingEvent(awb, 17, 'OUT FOR DELIVERY', '2026-12-28 08:00:00', { undelivered_reason: 'Call 98290 12345 first', courier_name: 'Delhivery 9829012345' }),
      scans: [
        // No Shiprocket label: the courier's own text is all there is
        { date: '2026-12-28 08:00:00', status: 'OFD', activity: 'Out with Ramesh, mobile 9829012345', location: 'Jaipur hub, agent +91 98290 12345', 'sr-status': 17 },
      ],
    });
    const saved = await Order.findById(order._id);
    const stored = JSON.stringify(saved.shipment);
    assert.ok(!/98290\s?12345|9829012345/.test(stored), 'no phone number stored anywhere in the shipment');
    const event = saved.shipment.timeline.at(-1);
    assert.equal(event.label, 'Out for delivery', 'the label is the shop\'s words, not the courier text');
    assert.ok(event.location.length <= 120 && event.activity.length <= 160);

    const seen = (await api(app, customer.token).get(`/api/orders/${order._id}`)).body.data.order.tracking;
    assert.deepEqual(seen.events[0], { label: 'Out for delivery', location: event.location, at: seen.events[0].at });
    assert.ok(!JSON.stringify(seen).includes('Ramesh'), 'the courier activity text never reaches the customer');
  });
});

describe('the shipment lock and cancelling during a shipment', () => {
  it('a cancel while the courier is being booked is refused; after it, the cancel cancels the shipment and the order', async () => {
    const { order } = await placeCodOrder();
    await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment`).send({});
    let duringBooking;
    fake.before('serviceability', async () => {
      duringBooking = await api(app, admin.token).put(`/api/orders/${order._id}/status`).send({ status: 'cancelled' });
    });
    const booked = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment/continue`).send({});
    assert.equal(booked.status, 200);
    assert.equal(duringBooking.status, 409, 'the cancel could not slip in while the shipment action held the order');
    assert.equal((await Order.findById(order._id)).orderStatus, 'processing');

    const cancel = await api(app, admin.token).put(`/api/orders/${order._id}/status`).send({ status: 'cancelled' });
    assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
    const saved = await Order.findById(order._id);
    assert.equal(saved.orderStatus, 'cancelled');
    assert.equal(saved.shipment.status, 'cancelled');
    assert.equal(fake.callsTo('cancel').length, 1, 'the booked courier was cancelled at Shiprocket');
  });

  it('an order cancelled after the lock was lost never gets a courier booked, and the other holder keeps its lock', async () => {
    const { order } = await placeCodOrder();
    await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment`).send({});
    // While the courier list is read, the lock expires and another action takes it and the order
    // is cancelled (as a cancel landing after the expiry would)
    fake.before('serviceability', async () => {
      await Order.updateOne(
        { _id: order._id },
        { $set: { shipmentLockOwner: 'someone-else', shipmentLockUntil: new Date(Date.now() + 60000), orderStatus: 'cancelled' } }
      );
    });
    const res = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment/continue`).send({});
    assert.equal(res.status, 409);
    assert.equal(fake.callsTo('assign').length, 0, 'no courier booked for a cancelled order');
    const saved = await Order.findById(order._id).select('+shipmentLockOwner');
    assert.equal(saved.shipmentLockOwner, 'someone-else', 'released only by its owner');
    assert.equal(saved.shipment.lastError?.message, undefined, 'nothing written without the lock');
  });

  it('an order cancelled while the lock is held by an expired action: the shipment flow re-checks before the pickup', async () => {
    const { order } = await placeCodOrder();
    await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment`).send({});
    fake.before('assign', async () => {
      // The order is cancelled by hand in the database while the courier is booked
      await Order.updateOne({ _id: order._id }, { $set: { orderStatus: 'cancelled' } });
    });
    const res = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment/continue`).send({});
    assert.equal(res.status, 409);
    assert.match(res.body.message, /cancelled/);
    assert.equal(fake.callsTo('pickup').length, 0, 'no pickup booked for a cancelled order');
  });

  it('a lock that has expired is taken over, and the old holder can no longer write', async () => {
    const { order } = await placeCodOrder();
    await Order.updateOne({ _id: order._id }, { $set: { shipmentLockOwner: 'stale', shipmentLockUntil: new Date(Date.now() - 1000) } });
    const started = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment`).send({});
    assert.equal(started.status, 201);
    const saved = await Order.findById(order._id).select('+shipmentLockOwner +shipmentLockUntil');
    assert.equal(saved.shipmentLockOwner, undefined, 'released by the action that took it');
  });
});

describe('Refresh tracking and sync', () => {
  it('reads the tracking API and applies it like a webhook; says so when there are no scans yet', async () => {
    const { order } = await placeCodOrder();
    const shipped = await shipAll(order._id);
    const awb = shipped.shipment.awb;
    const none = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment/refresh`).send({});
    assert.equal(none.status, 200);
    assert.match(none.body.message, /not scanned/);

    fake.setTracking(awb, {
      track_status: 1,
      shipment_status: 18,
      etd: '2026-12-30 18:00:00',
      track_url: 'https://shiprocket.co//tracking/' + awb,
      shipment_track: [{ awb_code: awb, courier_name: 'Xpressbees Surface', current_status: 'In Transit' }],
      shipment_track_activities: [
        { date: '2026-12-27 09:00:00', activity: 'Bagged, agent 9876543210', location: 'Jaipur', 'sr-status': '18', 'sr-status-label': 'IN TRANSIT' },
        { date: '2026-12-26 15:00:00', activity: 'Picked', location: 'Jaipur', 'sr-status': '42', 'sr-status-label': 'PICKED UP' },
        { date: '2026-12-26 16:00:00', activity: '2026-12-30 08:30', location: '', 'sr-status': 'NA', 'sr-status-label': 'NA' },
      ],
    });
    const refreshed = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment/refresh`).send({});
    assert.equal(refreshed.status, 200);
    const saved = refreshed.body.data.order;
    assert.equal(saved.orderStatus, 'shipped');
    assert.equal(saved.shipment.trackUrl, `https://shiprocket.co/tracking/${awb}`);
    assert.equal(saved.shipment.timeline.length, 3, 'courier note (NA) left out');
    assert.ok(!JSON.stringify(saved.shipment.timeline).includes('9876543210'), 'agent phone numbers hidden');

    const sync = await api(app, staff.token).post('/api/shipping/sync').send({});
    assert.equal(sync.status, 200);
    assert.equal(sync.body.data.checked, 1);
  });
});

describe('cancelling', () => {
  it('cancelling an order before pickup cancels its Shiprocket order first', async () => {
    const { order } = await placeCodOrder();
    const shipped = await shipAll(order._id);
    const res = await api(app, admin.token).put(`/api/orders/${order._id}/status`).send({ status: 'cancelled', note: 'Customer asked' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(fake.callsTo('cancel')[0].body.ids[0], shipped.shipment.srOrderId);
    const saved = await Order.findById(order._id);
    assert.equal(saved.orderStatus, 'cancelled');
    assert.equal(saved.shipment.status, 'cancelled');
    assert.equal(saved.trackingNumber, undefined);
  });

  it('refuses once the courier has the parcel, and keeps the order when Shiprocket cannot cancel', async () => {
    const { order } = await placeCodOrder();
    const shipped = await shipAll(order._id);
    fake.fail('cancel', { status: 400, body: { message: 'Oops. Something is went wrong.' } });
    const failed = await api(app, admin.token).put(`/api/orders/${order._id}/status`).send({ status: 'cancelled' });
    assert.equal(failed.status, 422);
    assert.match(failed.body.message, /The order was not cancelled/);
    assert.equal((await Order.findById(order._id)).orderStatus, 'processing');

    await webhook(trackingEvent(shipped.shipment.awb, 42, 'PICKED UP', '2026-12-26 15:00:00'));
    const cancelShipmentOnly = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment/cancel`).send({});
    assert.equal(cancelShipmentOnly.status, 409);
    assert.match(cancelShipmentOnly.body.message, /courier already has this parcel/);
  });

  it('a cancelled shipment can be made again, under a new Shiprocket order id', async () => {
    const { order } = await placeCodOrder();
    await shipAll(order._id);
    const cancelled = await api(app, staff.token).post(`/api/shipping/orders/${order._id}/shipment/cancel`).send({});
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.data.order.shipment.status, 'cancelled');
    const again = await shipAll(order._id);
    assert.equal(again.shipment.reference, `${order.orderNumber}-2`);
    assert.equal(again.shipment.attempt, 2);
    assert.equal(fake.state.orders.size, 2);
  });

  it('manual tracking is refused while a Shiprocket shipment exists', async () => {
    const { order } = await placeCodOrder();
    await shipAll(order._id);
    const res = await api(app, admin.token).put(`/api/orders/${order._id}/tracking`).send({ trackingNumber: 'X', courier: 'Y' });
    assert.equal(res.status, 409);
  });
});

describe('what customers see', () => {
  it('courier, AWB, tracking link, expected date and scans; never the label, manifest or Shiprocket ids', async () => {
    const { order } = await placeCodOrder();
    const shipped = await shipAll(order._id);
    await webhook(trackingEvent(shipped.shipment.awb, 42, 'PICKED UP', '2026-12-26 15:00:00'));

    const one = await api(app, customer.token).get(`/api/orders/${order._id}`);
    const list = await api(app, customer.token).get('/api/orders/my-orders');
    for (const seen of [one.body.data.order, list.body.data.orders[0]]) {
      assert.equal(seen.shipment, undefined);
      const text = JSON.stringify(seen);
      for (const hidden of ['labels/', 'manifests/', 'srOrderId', 'shipmentId', 'labelUrl', 'lastError', 'attention']) {
        assert.ok(!text.includes(hidden), `a customer must not see ${hidden}`);
      }
      assert.equal(seen.tracking.awb, shipped.shipment.awb);
      assert.equal(seen.tracking.courierName, 'Delhivery Surface');
      assert.equal(seen.tracking.statusLabel, 'Picked up by the courier');
      assert.match(seen.tracking.trackUrl, /^https:\/\/shiprocket\.co\/tracking\//);
      assert.equal(seen.tracking.events[0].label, 'Picked up by the courier');
      assert.deepEqual(Object.keys(seen.tracking.events[0]).sort(), ['at', 'label', 'location']);
    }
    const panel = await api(app, admin.token).get(`/api/orders/${order._id}`);
    assert.match(panel.body.data.order.shipment.labelUrl, /labels/);
  });

  it('a guest sees the same tracking on the private link', async () => {
    const product = await createProduct({ price: 800 });
    const body = orderBody([{ product: product._id.toString(), quantity: 1 }], { email: 'guest.track@example.com' });
    body.shippingAddress.phone = '9876543210';
    const placed = await api(app).post('/api/guest/orders').send(body);
    assert.equal(placed.status, 201, JSON.stringify(placed.body));
    const { orderId, token } = placed.body.data.access;
    assert.equal(placed.body.data.order.tracking, null, 'nothing to track before shipping');
    const shipped = await shipAll(orderId);
    assert.equal(fake.callsTo('create')[0].body.billing_email, 'guest.track@example.com');
    const view = await api(app).post('/api/guest/orders/view').send({ orderId, token });
    assert.equal(view.body.data.order.tracking.awb, shipped.shipment.awb);
    assert.equal(view.body.data.order.shipment, undefined);
  });
});

describe('delivery check for shoppers', () => {
  it('answers serviceability, COD and dates; caches per PIN code and weight step', async () => {
    await Settings.create({ shipping: { estimatedDeliveryDays: { min: 3, max: 7 }, dispatchDays: 1 } });
    const product = await createProduct({ weight: 40 });
    const ask = (pincode, quantity = 1) =>
      api(app).post('/api/shipping/serviceability').send({ pincode, items: [{ product: product._id.toString(), quantity }] });

    const ok = await ask('110001');
    assert.equal(ok.status, 200);
    assert.deepEqual(
      { source: ok.body.data.source, serviceable: ok.body.data.serviceable, cod: ok.body.data.cod.available, estimate: ok.body.data.estimate },
      // fastest 2 days; default courier (recommended, 4 days); plus 1 day to pack
      { source: 'shiprocket', serviceable: true, cod: true, estimate: { minDays: 3, maxDays: 5 } }
    );
    await ask('110001', 2);
    assert.equal(fake.callsTo('serviceability').length, 1, 'same PIN, same 0.5 kg step: cached');
    await ask('110001', 20);
    assert.equal(fake.callsTo('serviceability').length, 2, 'a heavier bag asks again');
    assert.equal(fake.callsTo('serviceability')[1].query.weight, '1');

    const noCod = await ask(NO_COD_PIN);
    assert.equal(noCod.body.data.serviceable, true);
    assert.equal(noCod.body.data.cod.available, false);
    assert.match(noCod.body.data.cod.reason, /not available/);

    const none = await ask(NOT_SERVICEABLE_PIN);
    assert.equal(none.body.data.serviceable, false);
    assert.equal(none.body.data.estimate, null);

    const bad = await api(app).post('/api/shipping/serviceability').send({ pincode: '012345' });
    assert.equal(bad.status, 400);
  });

  it('falls back to the Settings window when Shiprocket fails, and does not hammer it', async () => {
    await Settings.create({ shipping: { estimatedDeliveryDays: { min: 4, max: 6 } } });
    fake.fail('serviceability', { status: 500, body: {} }, 10);
    const res = await api(app).post('/api/shipping/serviceability').send({ pincode: '110001' });
    assert.equal(res.status, 200);
    assert.deepEqual(
      { source: res.body.data.source, fallback: res.body.data.fallback, serviceable: res.body.data.serviceable, estimate: res.body.data.estimate },
      { source: 'settings', fallback: true, serviceable: null, estimate: { minDays: 4, maxDays: 6 } }
    );
    const calls = fake.callsTo('serviceability').length;
    await api(app).post('/api/shipping/serviceability').send({ pincode: '110001' });
    assert.equal(fake.callsTo('serviceability').length, calls, 'a failure is remembered for a minute');
  });
});

describe('placing an order re-checks delivery', () => {
  it('refuses a PIN code no courier serves, and COD where couriers take no COD, before taking stock', async () => {
    const product = await createProduct({ stock: 3 });
    const place = (pincode, paymentMethod) => {
      const body = orderBody([{ product: product._id.toString(), quantity: 1 }], { paymentMethod });
      body.shippingAddress.pincode = pincode;
      return api(app, customer.token).post('/api/orders').send(body);
    };
    const none = await place(NOT_SERVICEABLE_PIN, 'cod');
    assert.equal(none.status, 400);
    assert.match(none.body.message, /do not deliver to PIN code 194101/);
    const noCod = await place(NO_COD_PIN, 'cod');
    assert.equal(noCod.status, 400);
    assert.match(noCod.body.message, /Cash on delivery is not available/);
    assert.equal((await Product.findById(product._id)).stock, 3);
    const online = await place(NO_COD_PIN, 'razorpay');
    assert.equal(online.status, 201);
  });

  it('a guest order is checked the same way', async () => {
    const product = await createProduct();
    const body = orderBody([{ product: product._id.toString(), quantity: 1 }], { email: 'guest.pin@example.com' });
    body.shippingAddress.pincode = NOT_SERVICEABLE_PIN;
    const res = await api(app).post('/api/guest/orders').send(body);
    assert.equal(res.status, 400);
    assert.match(res.body.message, /do not deliver/);
  });

  it('when Shiprocket cannot be reached, the order goes through (fails open) and a warning is logged', async () => {
    fake.fail('serviceability', 'network', 10);
    const { order } = await placeCodOrder({ pincode: NOT_SERVICEABLE_PIN });
    assert.equal(order.orderStatus, 'pending');
    assert.ok(logLines.some((l) => l.includes('Order accepted without a delivery check')));
  });
});

describe('automatic shipments', () => {
  it('books the shipment when an order is confirmed, if Settings ask for it', async () => {
    await Settings.create({ shipping: { autoCreateShipment: true } });
    const { order } = await placeCodOrder();
    const confirmed = await api(app, admin.token).put(`/api/orders/${order._id}/status`).send({ status: 'confirmed' });
    assert.equal(confirmed.status, 200);
    let saved;
    for (let i = 0; i < 50; i++) {
      saved = await Order.findById(order._id);
      if (saved.shipment?.step === 'done') break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(saved.shipment.step, 'done');
    assert.equal(saved.shipment.courierId, 10, 'the default courier');
    assert.equal(saved.orderStatus, 'processing');
  });

  it('does nothing on confirmation when the setting is off (the default)', async () => {
    const { order } = await placeCodOrder();
    await api(app, admin.token).put(`/api/orders/${order._id}/status`).send({ status: 'confirmed' });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal((await Order.findById(order._id)).shipment, undefined);
    assert.equal(fake.callsTo('create').length, 0);
  });
});
