/**
 * Admin-panel read models: customers, analytics and inventory.
 * Revenue rules are in accounts.test.js (BE-11); this file covers each route's success and edges.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { startTestApp, stopTestApp, resetDb, api, createUser, createProduct, createCategory, orderBody } = require('./helpers/setup');

const User = require('../src/models/User');
const Product = require('../src/models/Product');
const Order = require('../src/models/Order');

let app;
let admin;
let staff;

before(async () => {
  app = await startTestApp();
});
after(stopTestApp);
beforeEach(async () => {
  await resetDb();
  admin = await createUser({ role: 'admin' });
  staff = await createUser({ role: 'staff' });
});

/** A customer with one delivered COD order (revenue) and one pending order. */
const customerWithOrders = async (overrides = {}) => {
  const buyer = await createUser(overrides);
  const category = await createCategory({ name: `Rings ${Date.now()}${Math.random()}` });
  const product = await createProduct({ price: 2000, stock: 20, category: category._id });
  const place = () => api(app, buyer.token).post('/api/orders').send(orderBody([{ product: product._id.toString(), quantity: 1 }]));
  const delivered = (await place()).body.data.order;
  await Order.updateOne({ _id: delivered._id }, { orderStatus: 'delivered', paymentStatus: 'completed' });
  await place();
  return { buyer, product, category, delivered };
};

describe('customers', () => {
  it('lists customers only (no staff or admins) with order counts and spend', async () => {
    const { buyer, delivered } = await customerWithOrders({ fullName: 'Kavya Iyer' });
    const res = await api(app, staff.token).get('/api/customers?search=kavya');
    assert.equal(res.status, 200);
    const [row] = res.body.data.customers;
    assert.equal(row.email, buyer.user.email);
    assert.equal(row.orderCount, 2);
    assert.equal(row.totalSpent, delivered.totalAmount);
    assert.equal(row.password, undefined);
    const all = await api(app, staff.token).get('/api/customers');
    assert.ok(all.body.data.customers.every((c) => c.role === 'customer'));
  });

  it('reads one customer, their orders, and the customer stats', async () => {
    const { buyer } = await customerWithOrders();
    const one = await api(app, staff.token).get(`/api/customers/${buyer.user._id}`);
    assert.equal(one.status, 200);
    assert.equal(one.body.data.customer.email, buyer.user.email);
    const orders = await api(app, staff.token).get(`/api/customers/${buyer.user._id}/orders`);
    assert.equal(orders.status, 200);
    assert.equal(orders.body.data.orders.length, 2);
    const stats = await api(app, staff.token).get('/api/customers/analytics/stats');
    assert.equal(stats.status, 200);
  });

  it('404s a staff or admin account and a missing id; 400s a malformed id', async () => {
    assert.equal((await api(app, admin.token).get(`/api/customers/${staff.user._id}`)).status, 404);
    assert.equal((await api(app, admin.token).get(`/api/customers/${new mongoose.Types.ObjectId()}`)).status, 404);
    assert.equal((await api(app, admin.token).get('/api/customers/nope/orders')).status, 400);
  });

  it('admins deactivate and reactivate a customer; staff cannot', async () => {
    const buyer = await createUser();
    assert.equal((await api(app, staff.token).put(`/api/customers/${buyer.user._id}/status`).send({ isActive: false })).status, 403);
    const off = await api(app, admin.token).put(`/api/customers/${buyer.user._id}/status`).send({ isActive: false });
    assert.equal(off.status, 200);
    assert.equal((await api(app, buyer.token).get('/api/auth/me')).status, 401);
    await api(app, admin.token).put(`/api/customers/${buyer.user._id}/status`).send({ isActive: true });
    // Deactivation ended the customer's sessions: once reactivated they sign in again
    assert.equal((await api(app, buyer.token).get('/api/auth/me')).status, 401);
    const relogin = await api(app).post('/api/auth/login').send({ email: buyer.user.email, password: 'Kesar-Jhumka-26' });
    assert.equal(relogin.status, 200);
    assert.equal((await api(app, relogin.body.data.token).get('/api/auth/me')).status, 200);
    assert.equal((await api(app, admin.token).put(`/api/customers/${buyer.user._id}/status`).send({ isActive: 'maybe' })).status, 400);
    // Text is refused, so 'false' can never be read as a truthy value
    for (const isActive of ['false', 'true', '0', 0]) {
      const res = await api(app, admin.token).put(`/api/customers/${buyer.user._id}/status`).send({ isActive });
      assert.equal(res.status, 400, JSON.stringify(isActive));
    }
    assert.equal((await User.findById(buyer.user._id)).isActive, true);
  });

  it('DELETE deactivates (keeps the record) and cannot touch a staff account', async () => {
    const buyer = await createUser();
    assert.equal((await api(app, admin.token).delete(`/api/customers/${buyer.user._id}`)).status, 200);
    const stored = await User.findById(buyer.user._id);
    assert.equal(stored.isActive, false);
    assert.equal((await api(app, admin.token).delete(`/api/customers/${staff.user._id}`)).status, 404);
    assert.equal((await User.findById(staff.user._id)).isActive, true);
  });
});

describe('analytics', () => {
  const ROUTES = ['dashboard', 'revenue', 'sales-by-category', 'customer-insights', 'product-performance'];

  it('answers every report for staff, with data from real orders', async () => {
    await customerWithOrders();
    for (const route of ROUTES) {
      const res = await api(app, staff.token).get(`/api/analytics/${route}`);
      assert.equal(res.status, 200, route);
      assert.equal(res.body.success, true);
    }
  });

  it('answers every report on an empty shop', async () => {
    for (const route of ROUTES) {
      assert.equal((await api(app, staff.token).get(`/api/analytics/${route}?period=7`)).status, 200, route);
    }
  });

  it('never answers 500 to an unreadable period or grouping', async () => {
    await customerWithOrders();
    for (const route of ROUTES) {
      for (const qs of ['period=abc', 'period=-5', 'period=99999999', 'groupBy=year', 'period[]=1']) {
        const res = await api(app, staff.token).get(`/api/analytics/${route}?${qs}`);
        assert.ok(res.status < 500, `${route}?${qs} -> ${res.status}`);
      }
    }
  });
});

describe('inventory', () => {
  it('shows stock with stats, filters, low-stock alerts, history and export', async () => {
    await createProduct({ name: 'Gold Hoop', stock: 0, price: 1000 });
    await createProduct({ name: 'Silver Band', stock: 3, price: 500 });
    await createProduct({ name: 'Pearl Drop', stock: 50, price: 100 });

    const overview = await api(app, staff.token).get('/api/inventory');
    assert.equal(overview.status, 200);
    assert.deepEqual(
      { ...overview.body.data.stats },
      { totalProducts: 3, lowStock: 1, outOfStock: 1, totalValue: 3 * 500 + 50 * 100 }
    );
    assert.equal((await api(app, staff.token).get('/api/inventory?stockStatus=out')).body.data.products[0].name, 'Gold Hoop');
    assert.equal((await api(app, staff.token).get('/api/inventory?search=pearl')).body.data.products.length, 1);

    const alerts = await api(app, staff.token).get('/api/inventory/alerts?threshold=5');
    assert.equal(alerts.body.data.count, 2);

    const exported = await api(app, staff.token).get('/api/inventory/export');
    assert.equal(exported.body.data.length, 3);
    assert.equal(exported.body.data.find((r) => r.Name === 'Gold Hoop').Status, 'Out of Stock');

    const product = await Product.findOne({ name: 'Silver Band' });
    const history = await api(app, staff.token).get(`/api/inventory/${product._id}/history`);
    assert.equal(history.body.data.product.currentStock, 3);
  });

  it('sets one product\'s stock, and refuses negative, fractional or non-numeric stock', async () => {
    const product = await createProduct({ stock: 5 });
    const res = await api(app, staff.token).put(`/api/inventory/${product._id}/stock`).send({ stock: 12, reason: 'Restock' });
    assert.equal(res.status, 200);
    assert.equal((await Product.findById(product._id)).stock, 12);
    for (const stock of [-1, 2.5, 'lots', undefined, null]) {
      const bad = await api(app, staff.token).put(`/api/inventory/${product._id}/stock`).send({ stock });
      assert.equal(bad.status, 400, `stock=${stock}`);
    }
    assert.equal((await Product.findById(product._id)).stock, 12);
    assert.equal((await api(app, staff.token).put(`/api/inventory/${new mongoose.Types.ObjectId()}/stock`).send({ stock: 1 })).status, 404);
  });

  it('bulk-updates stock and reports products it could not find', async () => {
    const a = await createProduct({ stock: 1 });
    const b = await createProduct({ stock: 1 });
    const missing = new mongoose.Types.ObjectId().toString();
    const res = await api(app, staff.token)
      .put('/api/inventory/bulk-update')
      .send({ updates: [{ productId: a._id, stock: 7 }, { productId: b._id, stock: 0 }, { productId: missing, stock: 3 }] });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.updated, 2);
    assert.equal(res.body.data.failed, 1);
    assert.equal((await Product.findById(a._id)).stock, 7);
  });

  it('refuses a bulk update with any invalid line before changing anything', async () => {
    const a = await createProduct({ stock: 1 });
    for (const bad of [{ productId: 'nope', stock: 3 }, { productId: a._id, stock: -2 }, { productId: a._id, stock: 1.5 }, { stock: 3 }]) {
      const res = await api(app, staff.token)
        .put('/api/inventory/bulk-update')
        .send({ updates: [{ productId: a._id, stock: 9 }, bad] });
      assert.equal(res.status, 400, JSON.stringify(bad));
      assert.equal((await Product.findById(a._id)).stock, 1, `first line applied despite ${JSON.stringify(bad)}`);
    }
    assert.equal((await api(app, staff.token).put('/api/inventory/bulk-update').send({ updates: [] })).status, 400);
  });
});
