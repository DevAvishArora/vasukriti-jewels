/**
 * Order reads and admin order routes, and ownership (IDOR) across orders, payment status and
 * addresses. Order creation, pricing, stock and coupons are in orders.test.js and quote.test.js.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const {
  startTestApp,
  stopTestApp,
  resetDb,
  api,
  createUser,
  createProduct,
  orderBody,
  shippingAddress,
} = require('./helpers/setup');
const { installStubs } = require('./helpers/stubs');

const Order = require('../src/models/Order');
const Product = require('../src/models/Product');
const User = require('../src/models/User');

let app;
let admin;
let staff;
let alice;
let bob;

before(async () => {
  app = await startTestApp();
  installStubs();
  await resetDb();
  admin = await createUser({ role: 'admin' });
  staff = await createUser({ role: 'staff' });
  alice = await createUser();
  bob = await createUser();
});
after(stopTestApp);
beforeEach(async () => {
  await resetDb({ keep: ['users'] });
  await User.updateMany({}, { $set: { addresses: [] } });
});

const placeOrder = async (buyer = alice, overrides = {}) => {
  const product = await createProduct({ price: 1200, stock: 10 });
  const res = await api(app, buyer.token)
    .post('/api/orders')
    .send(orderBody([{ product: product._id.toString(), quantity: 1 }], overrides));
  assert.equal(res.status, 201, res.body.message);
  return { order: res.body.data.order, product };
};

describe('a customer sees only their own orders', () => {
  it('GET /orders/my-orders lists only the caller\'s orders, filtered by status', async () => {
    await placeOrder(alice);
    await placeOrder(alice);
    await placeOrder(bob);
    const mine = await api(app, alice.token).get('/api/orders/my-orders');
    assert.equal(mine.status, 200);
    assert.equal(mine.body.data.pagination.total, 2);
    assert.ok(mine.body.data.orders.every((o) => o.user === alice.user._id.toString()));
    const none = await api(app, alice.token).get('/api/orders/my-orders?status=delivered');
    assert.equal(none.body.data.orders.length, 0);
  });

  it('GET /orders/:id gives the owner and panel users the order, and another customer 403', async () => {
    const { order } = await placeOrder(alice);
    assert.equal((await api(app, alice.token).get(`/api/orders/${order._id}`)).status, 200);
    assert.equal((await api(app, staff.token).get(`/api/orders/${order._id}`)).status, 200);
    const other = await api(app, bob.token).get(`/api/orders/${order._id}`);
    assert.equal(other.status, 403);
    assert.equal(other.body.data, undefined);
  });

  it("GET /payment/status/:orderId refuses another customer's order without saying it exists", async () => {
    const { order } = await placeOrder(alice, { paymentMethod: 'razorpay' });
    const own = await api(app, alice.token).get(`/api/payment/status/${order._id}`);
    assert.equal(own.status, 200);
    assert.equal(own.body.data.paymentStatus, 'pending');
    const other = await api(app, bob.token).get(`/api/payment/status/${order._id}`);
    const missing = await api(app, bob.token).get(`/api/payment/status/${new mongoose.Types.ObjectId()}`);
    assert.equal(other.status, 404);
    assert.equal(other.body.message, missing.body.message);
  });

  it("a customer cannot change an order's status, payment or tracking, even their own", async () => {
    const { order } = await placeOrder(alice);
    for (const [url, body] of [
      [`/api/orders/${order._id}/status`, { status: 'cancelled' }],
      [`/api/orders/${order._id}/payment`, { paymentStatus: 'completed' }],
      [`/api/orders/${order._id}/tracking`, { trackingNumber: 'T1', courier: 'DTDC' }],
    ]) {
      assert.equal((await api(app, alice.token).put(url).send(body)).status, 403, url);
    }
    const stored = await Order.findById(order._id);
    assert.equal(stored.orderStatus, 'pending');
    assert.equal(stored.paymentStatus, 'pending');
  });
});

describe('admin order list and stats', () => {
  it('lists every order with search, status filter, dates and pagination', async () => {
    await placeOrder(alice);
    const { order } = await placeOrder(bob);
    await placeOrder(bob);
    const all = await api(app, staff.token).get('/api/orders?limit=2&page=2');
    assert.equal(all.status, 200);
    assert.equal(all.body.data.pagination.total, 3);
    assert.equal(all.body.data.orders.length, 1);

    const byNumber = await api(app, staff.token).get(`/api/orders?search=${order.orderNumber}`);
    assert.equal(byNumber.body.data.orders.length, 1);
    assert.equal(byNumber.body.data.orders[0].user.email, bob.user.email);

    const today = new Date().toISOString().slice(0, 10);
    const ranged = await api(app, staff.token).get(`/api/orders?startDate=${today}&status=pending&sortBy=totalAmount&sortOrder=asc`);
    assert.equal(ranged.body.data.pagination.total, 3);
  });

  it('answers 400, not 500, for an unreadable date filter', async () => {
    const res = await api(app, staff.token).get('/api/orders?startDate=yesterday-ish');
    assert.equal(res.status, 400);
  });

  it('GET /orders/stats counts orders by status and revenue from paid orders only', async () => {
    const { order } = await placeOrder(alice);
    await placeOrder(bob);
    await Order.updateOne({ _id: order._id }, { paymentStatus: 'completed' });
    const res = await api(app, staff.token).get('/api/orders/stats');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.totalOrders, 2);
    assert.equal(res.body.data.pendingOrders, 2);
    assert.equal(res.body.data.totalRevenue, order.totalAmount);
    assert.equal(res.body.data.recentOrders.length, 2);
  });
});

describe('admin order changes', () => {
  it('staff move an order through confirmed, processing, shipped and delivered', async () => {
    const { order } = await placeOrder(alice);
    for (const status of ['confirmed', 'processing', 'shipped', 'delivered']) {
      const res = await api(app, staff.token).put(`/api/orders/${order._id}/status`).send({ status });
      assert.equal(res.status, 200, `${status}: ${res.body.message}`);
    }
    const stored = await Order.findById(order._id);
    assert.equal(stored.orderStatus, 'delivered');
    assert.equal(stored.paymentStatus, 'completed', 'cash on delivery is collected on delivery');
    assert.deepEqual(stored.statusHistory.map((h) => h.status), ['pending', 'confirmed', 'processing', 'shipped', 'delivered']);
  });

  it('refuses an unknown status, a missing order and a malformed id', async () => {
    const { order } = await placeOrder(alice);
    assert.equal((await api(app, staff.token).put(`/api/orders/${order._id}/status`).send({ status: 'lost' })).status, 400);
    assert.equal((await api(app, staff.token).put(`/api/orders/${new mongoose.Types.ObjectId()}/status`).send({ status: 'confirmed' })).status, 404);
    assert.equal((await api(app, staff.token).put('/api/orders/nope/status').send({ status: 'confirmed' })).status, 400);
  });

  it('records a manual payment status and refuses an unknown one', async () => {
    const { order } = await placeOrder(alice);
    const res = await api(app, staff.token).put(`/api/orders/${order._id}/payment`).send({ paymentStatus: 'completed' });
    assert.equal(res.status, 200);
    assert.equal((await Order.findById(order._id)).paymentStatus, 'completed');
    assert.equal((await api(app, staff.token).put(`/api/orders/${order._id}/payment`).send({ paymentStatus: 'paid' })).status, 400);
  });

  it('never lets the payment route rewrite the Razorpay ids an order was verified against', async () => {
    const { order } = await placeOrder(alice, { paymentMethod: 'razorpay' });
    await Order.updateOne({ _id: order._id }, { 'paymentDetails.razorpayOrderId': 'order_real', 'paymentDetails.razorpayAmount': 120000 });
    await api(app, staff.token)
      .put(`/api/orders/${order._id}/payment`)
      .send({ paymentStatus: 'pending', paymentDetails: { razorpayOrderId: 'order_forged', razorpayAmount: 1 } });
    const stored = await Order.findById(order._id).lean();
    assert.equal(stored.paymentDetails.razorpayOrderId, 'order_real');
    assert.equal(stored.paymentDetails.razorpayAmount, 120000);
  });

  it('adds tracking, which ships the order, and refuses it for a cancelled or delivered order', async () => {
    const { order } = await placeOrder(alice);
    const res = await api(app, staff.token).put(`/api/orders/${order._id}/tracking`).send({ trackingNumber: 'AWB123', courier: 'Delhivery' });
    assert.equal(res.status, 200);
    const stored = await Order.findById(order._id);
    assert.equal(stored.orderStatus, 'shipped');
    assert.equal(stored.trackingNumber, 'AWB123');
    assert.equal(stored.statusHistory.at(-1).status, 'shipped');

    const { order: cancelled } = await placeOrder(bob);
    await api(app, staff.token).put(`/api/orders/${cancelled._id}/status`).send({ status: 'cancelled' });
    const refused = await api(app, staff.token).put(`/api/orders/${cancelled._id}/tracking`).send({ trackingNumber: 'X', courier: 'Y' });
    assert.equal(refused.status, 400);
    assert.equal((await api(app, staff.token).put(`/api/orders/${order._id}/tracking`).send({ courier: 'Y' })).status, 400);
  });

  it('does not ship an order that was cancelled while the tracking request was in flight', async () => {
    const { order, product } = await placeOrder(alice);
    // The tracking request reads the order before the cancel lands, then writes after it
    const stale = await Order.findById(order._id);
    await api(app, staff.token).put(`/api/orders/${order._id}/status`).send({ status: 'cancelled' });
    const originalFindById = Order.findById;
    Order.findById = function findStaleOnce(...args) {
      Order.findById = originalFindById;
      const query = originalFindById.apply(this, args);
      query.exec = async () => stale;
      query.then = (resolve, reject) => Promise.resolve(stale).then(resolve, reject);
      return query;
    };
    try {
      const res = await api(app, staff.token).put(`/api/orders/${order._id}/tracking`).send({ trackingNumber: 'AWB9', courier: 'DTDC' });
      assert.notEqual(res.status, 200);
    } finally {
      Order.findById = originalFindById;
    }
    const stored = await Order.findById(order._id);
    assert.equal(stored.orderStatus, 'cancelled');
    assert.equal((await Product.findById(product._id)).stock, 10, 'the cancel gave the stock back');
  });
});

describe('addresses belong to their owner', () => {
  const address = (overrides = {}) => ({ ...shippingAddress(), phone: '9876543210', label: 'home', ...overrides });

  it('adds, lists, updates, sets default and deletes the caller\'s addresses', async () => {
    const first = await api(app, alice.token).post('/api/addresses').send(address());
    assert.equal(first.status, 201);
    assert.equal(first.body.data.address.isDefault, true, 'the first address is the default');
    const second = await api(app, alice.token).post('/api/addresses').send(address({ city: 'Pune', label: 'work' }));
    const secondId = second.body.data.address._id;

    const list = await api(app, alice.token).get('/api/addresses');
    assert.equal(list.body.data.addresses.length, 2);

    const updated = await api(app, alice.token).put(`/api/addresses/${secondId}`).send(address({ city: 'Mumbai' }));
    assert.equal(updated.body.data.address.city, 'Mumbai');

    await api(app, alice.token).patch(`/api/addresses/${secondId}/set-default`);
    const after = (await api(app, alice.token).get('/api/addresses')).body.data.addresses;
    assert.deepEqual(after.map((a) => a.isDefault), [false, true]);

    assert.equal((await api(app, alice.token).delete(`/api/addresses/${secondId}`)).status, 200);
    const left = (await api(app, alice.token).get('/api/addresses')).body.data.addresses;
    assert.equal(left.length, 1);
    assert.equal(left[0].isDefault, true, 'deleting the default makes the next one default');
  });

  it("another customer cannot read, change, default or delete them (404, nothing changes)", async () => {
    const id = (await api(app, alice.token).post('/api/addresses').send(address())).body.data.address._id;
    assert.equal((await api(app, bob.token).get('/api/addresses')).body.data.addresses.length, 0);
    assert.equal((await api(app, bob.token).put(`/api/addresses/${id}`).send(address({ city: 'Hacked' }))).status, 404);
    assert.equal((await api(app, bob.token).patch(`/api/addresses/${id}/set-default`)).status, 404);
    assert.equal((await api(app, bob.token).delete(`/api/addresses/${id}`)).status, 404);
    const stored = (await User.findById(alice.user._id)).addresses;
    assert.equal(stored.length, 1);
    assert.equal(stored[0].city, 'Testville');
  });

  it('refuses a bad phone, pincode or label with 400, and 404s a malformed id', async () => {
    for (const overrides of [{ phone: '12345' }, { pincode: '0110' }, { label: 'holiday' }, { fullName: '' }]) {
      const res = await api(app, alice.token).post('/api/addresses').send(address(overrides));
      assert.equal(res.status, 400, JSON.stringify(overrides));
    }
    assert.equal((await api(app, alice.token).delete('/api/addresses/nope')).status, 404);
  });
});
