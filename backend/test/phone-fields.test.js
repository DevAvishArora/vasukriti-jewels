/**
 * Phone numbers on every customer form are mobile numbers stored as E.164 (+919876543210):
 * addresses, the checkout's shipping address, registration, the profile and the contact form.
 * 10-digit Indian numbers (what was saved before) are still accepted and normalised. Also the
 * PIN code rule on the checkout's shipping address, and the contact form's email check.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, stopTestApp, resetDb, api, createUser, createProduct, orderBody } = require('./helpers/setup');
const { toE164 } = require('../src/utils/phone');

const User = require('../src/models/User');
const Contact = require('../src/models/Contact');

let app;

before(async () => {
  app = await startTestApp();
});
after(stopTestApp);
beforeEach(() => resetDb());

const address = (overrides = {}) => ({
  label: 'home',
  fullName: 'Meera Shopper',
  phone: '9876543210',
  addressLine1: '14 Lotus Street',
  city: 'Jaipur',
  state: 'Rajasthan',
  pincode: '302001',
  ...overrides,
});

describe('toE164', () => {
  it('normalises the ways an Indian mobile number is typed', () => {
    for (const typed of ['9876543210', '+919876543210', '+91 98765 43210', '098765 43210', '919876543210', '98765-43210', ' (98765) 43210 ']) {
      assert.equal(toE164(typed), '+919876543210', typed);
    }
  });

  it('accepts mobile numbers of other countries', () => {
    assert.equal(toE164('+44 7400 123456'), '+447400123456');
    assert.equal(toE164('+1 415 555 2671'), '+14155552671');
  });

  it('refuses landlines, short or long numbers, letters and non-strings', () => {
    for (const bad of ['+91 11 2345 6789', '12345', '5876543210', '98765432101', '98765abcde', 'call 9876543210', '', null, undefined, 9876543210, ['9876543210']]) {
      assert.equal(toE164(bad), null, String(bad));
    }
  });
});

describe('addresses', () => {
  it('stores a 10-digit number and an international one as E.164', async () => {
    const { user, token } = await createUser();
    const indian = await api(app, token).post('/api/addresses').send(address({ phone: '98765 43210' }));
    assert.equal(indian.status, 201, JSON.stringify(indian.body));
    assert.equal(indian.body.data.address.phone, '+919876543210');
    const uk = await api(app, token).post('/api/addresses').send(address({ phone: '+447400123456' }));
    assert.equal(uk.status, 201);
    const stored = await User.findById(user._id);
    assert.deepEqual(stored.addresses.map((a) => a.phone), ['+919876543210', '+447400123456']);
  });

  it('refuses a landline, a short number and a bad PIN with the field named', async () => {
    const { token } = await createUser();
    for (const [overrides, field] of [
      [{ phone: '+91 11 2345 6789' }, 'phone'],
      [{ phone: '12345' }, 'phone'],
      [{ phone: '' }, 'phone'],
      [{ pincode: '012345' }, 'pincode'],
      [{ pincode: '30200' }, 'pincode'],
    ]) {
      const res = await api(app, token).post('/api/addresses').send(address(overrides));
      assert.equal(res.status, 400, JSON.stringify(overrides));
      assert.equal(res.body.errors[0].field, field);
    }
  });

  it('normalises the number when an old address is edited', async () => {
    const { user, token } = await createUser();
    await User.updateOne({ _id: user._id }, { $push: { addresses: { ...address(), phone: '9876543210', isDefault: true } } });
    const [old] = (await User.findById(user._id)).addresses;
    assert.equal(old.phone, '9876543210');
    const res = await api(app, token).put(`/api/addresses/${old._id}`).send(address({ city: 'Jodhpur', phone: old.phone }));
    assert.equal(res.status, 200);
    assert.equal(res.body.data.address.phone, '+919876543210');
  });
});

describe('the checkout shipping address', () => {
  it('orders with a saved 10-digit number, storing E.164', async () => {
    const { token } = await createUser();
    const product = await createProduct({ stock: 3 });
    const res = await api(app, token).post('/api/orders').send(orderBody([{ product: product._id, quantity: 1 }], { shippingAddress: address({ phone: '9876543210' }) }));
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.order.shippingAddress.phone, '+919876543210');
  });

  it('refuses a bad phone and a bad PIN before anything is reserved', async () => {
    const { token } = await createUser();
    const product = await createProduct({ stock: 3 });
    for (const overrides of [{ phone: '123' }, { pincode: '12' }, { pincode: 302001 }]) {
      const res = await api(app, token).post('/api/orders').send(orderBody([{ product: product._id, quantity: 1 }], { shippingAddress: address(overrides) }));
      assert.equal(res.status, 400, JSON.stringify(overrides));
    }
  });
});

describe('registration and profile', () => {
  it('stores the registration phone as E.164 and accepts an international number', async () => {
    const reg = await api(app).post('/api/auth/register').send({ fullName: 'Meera Shopper', email: 'meera@example.com', password: 'Str0ng!pass', phone: '098765 43210' });
    assert.equal(reg.status, 201, JSON.stringify(reg.body));
    assert.equal((await User.findOne({ email: 'meera@example.com' })).phone, '+919876543210');
    const abroad = await api(app).post('/api/auth/register').send({ fullName: 'Ravi Abroad', email: 'ravi@example.com', password: 'Str0ng!pass', phone: '+1 415 555 2671' });
    assert.equal(abroad.status, 201);
    assert.equal((await User.findOne({ email: 'ravi@example.com' })).phone, '+14155552671');
  });

  it('saves, refuses and clears the profile phone', async () => {
    const { user, token } = await createUser();
    const saved = await api(app, token).put('/api/users/profile').send({ phone: '91234 56780' });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.data.user.phone, '+919123456780');
    const refused = await api(app, token).put('/api/users/profile').send({ phone: '1234' });
    assert.equal(refused.status, 400);
    assert.equal(refused.body.errors[0].field, 'phone');
    const cleared = await api(app, token).put('/api/users/profile').send({ phone: '' });
    assert.equal(cleared.status, 200);
    assert.equal((await User.findById(user._id)).phone || '', '');
  });
});

describe('contact form', () => {
  const message = (overrides = {}) => ({
    name: 'Meera',
    email: 'meera+gifts@example.store',
    subject: 'Gift wrapping',
    message: 'Can you wrap the bangles as a gift?',
    ...overrides,
  });

  it('accepts a plus-address on a long domain and stores the phone as E.164', async () => {
    const res = await api(app).post('/api/contact').send(message({ phone: '98765 43210' }));
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const stored = await Contact.findOne({ email: 'meera+gifts@example.store' });
    assert.equal(stored.phone, '+919876543210');
  });

  it('refuses a bad email, a bad phone and a short message with the field named', async () => {
    for (const [overrides, field] of [
      [{ email: 'meera@' }, 'email'],
      [{ email: 'meera@example' }, 'email'],
      [{ phone: '555' }, 'phone'],
      [{ message: 'hi' }, 'message'],
    ]) {
      const res = await api(app).post('/api/contact').send(message(overrides));
      assert.equal(res.status, 400, JSON.stringify(overrides));
      assert.equal(res.body.errors[0].field, field);
    }
    assert.equal(await Contact.countDocuments(), 0);
  });
});
