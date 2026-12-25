/**
 * Profile, change-password and admin user management (admin only; staff are refused).
 * Email changes and staff creation basics are in accounts.test.js.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { startTestApp, stopTestApp, resetDb, api, createUser, createProduct, orderBody } = require('./helpers/setup');

const User = require('../src/models/User');

let app;

before(async () => {
  app = await startTestApp();
});
after(stopTestApp);
beforeEach(() => resetDb());

const login = (email, password) => api(app).post('/api/auth/login').send({ email, password });

describe('own profile', () => {
  it('reads and updates name and phone, never returning the password', async () => {
    const { user, token } = await createUser();
    const read = await api(app, token).get('/api/users/profile');
    assert.equal(read.status, 200);
    assert.equal(read.body.data.user.email, user.email);
    assert.equal(read.body.data.user.password, undefined);

    const updated = await api(app, token).put('/api/users/profile').send({ fullName: 'Asha Rao', phone: '9876543210' });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.data.user.fullName, 'Asha Rao');
    assert.equal(updated.body.data.user.password, undefined);
  });

  it('cannot change its own role, active flag or verification through the profile', async () => {
    const { user, token } = await createUser({ isVerified: false });
    await api(app, token).put('/api/users/profile').send({ role: 'admin', isActive: false, isVerified: true, fullName: 'Asha Rao' });
    const stored = await User.findById(user._id);
    assert.equal(stored.role, 'customer');
    assert.equal(stored.isActive, true);
    assert.equal(stored.isVerified, false);
  });

  it('refuses a too-short or non-text name with 400', async () => {
    const { token } = await createUser();
    assert.equal((await api(app, token).put('/api/users/profile').send({ fullName: 'A' })).status, 400);
    assert.equal((await api(app, token).put('/api/users/profile').send({ fullName: ['Asha'] })).status, 400);
  });
});

describe('change password', () => {
  it('changes the password: the old one stops working and the new one logs in', async () => {
    const { user, token } = await createUser();
    const res = await api(app, token).put('/api/users/change-password').send({ currentPassword: 'Kesar-Jhumka-26', newPassword: 'N3wPassword' });
    assert.equal(res.status, 200);
    assert.equal((await login(user.email, 'Kesar-Jhumka-26')).status, 401);
    assert.equal((await login(user.email, 'N3wPassword')).status, 200);
  });

  it('refuses a wrong current password with 401 and keeps the old one', async () => {
    const { user, token } = await createUser();
    const res = await api(app, token).put('/api/users/change-password').send({ currentPassword: 'wrong', newPassword: 'N3wPassword' });
    assert.equal(res.status, 401);
    assert.equal((await login(user.email, 'Kesar-Jhumka-26')).status, 200);
  });

  it('refuses missing, short, over-long and non-text passwords with 400, never 500', async () => {
    const { user, token } = await createUser();
    const bodies = [
      {},
      { currentPassword: 'Kesar-Jhumka-26' },
      { currentPassword: 'Kesar-Jhumka-26', newPassword: '123' },
      { currentPassword: 'Kesar-Jhumka-26', newPassword: 'x'.repeat(129) },
      { currentPassword: 'Kesar-Jhumka-26', newPassword: 12345678 },
      { currentPassword: 'Kesar-Jhumka-26', newPassword: ['a', 'b', 'c', 'd', 'e', 'f'] },
      { currentPassword: { $ne: '' }, newPassword: 'N3wPassword' },
      { currentPassword: ['Kesar-Jhumka-26'], newPassword: 'N3wPassword' },
    ];
    for (const body of bodies) {
      const res = await api(app, token).put('/api/users/change-password').send(body);
      assert.equal(res.status, 400, `${JSON.stringify(body)} -> ${res.status} ${res.body.message}`);
    }
    assert.equal((await login(user.email, 'Kesar-Jhumka-26')).status, 200);
  });
});

describe('admin user management', () => {
  it('lists, filters, reads with order stats, updates, toggles and deletes users', async () => {
    const admin = await createUser({ role: 'admin' });
    const buyer = await createUser({ fullName: 'Meera Shah' });
    await createUser({ role: 'staff' });
    const product = await createProduct();
    await api(app, buyer.token).post('/api/orders').send(orderBody([{ product: product._id.toString(), quantity: 1 }]));

    const list = await api(app, admin.token).get('/api/users?role=customer&search=meera');
    assert.equal(list.status, 200);
    assert.equal(list.body.data.users.length, 1);
    assert.equal(list.body.data.users[0].password, undefined);

    const one = await api(app, admin.token).get(`/api/users/${buyer.user._id}`);
    assert.equal(one.body.data.stats.totalOrders, 1);
    assert.equal(one.body.data.recentOrders.length, 1);

    const stats = await api(app, admin.token).get('/api/users/stats');
    assert.equal(stats.status, 200);
    assert.ok(stats.body.data.totalByRole.length >= 3);

    const updated = await api(app, admin.token).put(`/api/users/${buyer.user._id}`).send({ fullName: 'Meera S', role: 'staff' });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.data.role, 'staff');
    assert.equal(updated.body.data.password, undefined);

    const toggled = await api(app, admin.token).patch(`/api/users/${buyer.user._id}/toggle-status`);
    assert.equal(toggled.body.data.isActive, false);
    assert.equal((await api(app, buyer.token).get('/api/users/profile')).status, 401, 'a deactivated user is logged out');

    const refused = await api(app, admin.token).delete(`/api/users/${buyer.user._id}`);
    assert.equal(refused.status, 400, 'a user with orders is deactivated, not deleted');

    const empty = await createUser();
    assert.equal((await api(app, admin.token).delete(`/api/users/${empty.user._id}`)).status, 200);
    assert.equal(await User.countDocuments({ _id: empty.user._id }), 0);
  });

  it('creates staff who can log in, and refuses a duplicate email or a customer role', async () => {
    const admin = await createUser({ role: 'admin' });
    const body = { fullName: 'Ravi Kumar', email: 'ravi@example.com', password: 'Kesar-Jhumka-26', role: 'staff' };
    const created = await api(app, admin.token).post('/api/users').send(body);
    assert.equal(created.status, 201);
    assert.equal(created.body.data.password, undefined);
    assert.equal((await login('ravi@example.com', 'Kesar-Jhumka-26')).status, 200);
    assert.equal((await api(app, admin.token).post('/api/users').send(body)).status, 400);
    assert.equal((await api(app, admin.token).post('/api/users').send({ ...body, email: 'c@example.com', role: 'customer' })).status, 400);
  });

  it('an admin cannot demote, deactivate or delete themselves', async () => {
    const admin = await createUser({ role: 'admin' });
    const id = admin.user._id;
    assert.equal((await api(app, admin.token).put(`/api/users/${id}`).send({ role: 'customer' })).status, 400);
    assert.equal((await api(app, admin.token).patch(`/api/users/${id}/toggle-status`)).status, 400);
    assert.equal((await api(app, admin.token).delete(`/api/users/${id}`)).status, 400);
    const stored = await User.findById(id);
    assert.equal(stored.role, 'admin');
    assert.equal(stored.isActive, true);
  });

  it('refuses an unknown role, a bad email, a malformed id and a missing user', async () => {
    const admin = await createUser({ role: 'admin' });
    const other = await createUser();
    assert.equal((await api(app, admin.token).put(`/api/users/${other.user._id}`).send({ role: 'owner' })).status, 400);
    assert.equal((await api(app, admin.token).put(`/api/users/${other.user._id}`).send({ email: 'nope' })).status, 400);
    assert.equal((await api(app, admin.token).get('/api/users/nope')).status, 400);
    assert.equal((await api(app, admin.token).get(`/api/users/${new mongoose.Types.ObjectId()}`)).status, 404);
  });

  it('refuses an email already used by another account with a 4xx and keeps both accounts', async () => {
    const admin = await createUser({ role: 'admin' });
    const a = await createUser();
    const b = await createUser();
    const res = await api(app, admin.token).put(`/api/users/${a.user._id}`).send({ email: b.user.email });
    assert.ok([400, 409].includes(res.status), String(res.status));
    assert.equal((await User.findById(a.user._id)).email, a.user.email);
  });

  it('staff and customers cannot manage users', async () => {
    const staff = await createUser({ role: 'staff' });
    const customer = await createUser();
    for (const { token } of [staff, customer]) {
      assert.equal((await api(app, token).get('/api/users')).status, 403);
      assert.equal((await api(app, token).put(`/api/users/${customer.user._id}`).send({ role: 'admin' })).status, 403);
    }
    assert.equal((await User.findById(customer.user._id)).role, 'customer');
  });
});
