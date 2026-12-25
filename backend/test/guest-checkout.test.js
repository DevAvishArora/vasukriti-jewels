/**
 * Guest checkout: ordering without an account, private order links, guest payments, the limits,
 * coupons per guest, linking to accounts, Find my order, the admin side and the CSRF guards.
 * Each security requirement has a test here that fails without the code that enforces it.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const {
  startTestApp,
  stopTestApp,
  resetDb,
  api,
  nextIp,
  createUser,
  createProduct,
  shippingAddress,
  orderBody,
} = require('./helpers/setup');

const Order = require('../src/models/Order');
const Product = require('../src/models/Product');
const Coupon = require('../src/models/Coupon');
const User = require('../src/models/User');
const logger = require('../src/utils/logger');
const transporter = require('../src/config/email');
const { setRazorpayClient } = require('../src/controllers/paymentController');
const { setGoogleVerifier } = require('../src/utils/googleAuth');
const { hashToken } = require('../src/utils/tokenUtils');
const { tokenOpensOrder, issueGuestToken, LINK_TTL_DAYS } = require('../src/utils/guestAccess');
const { GUEST_LIMIT } = require('../src/controllers/guestOrderController');

let app;
let sentMail;
let logLines;
const originalLog = {};

before(async () => {
  app = await startTestApp();
  for (const level of ['error', 'warn', 'info']) {
    originalLog[level] = logger[level];
    logger[level] = (...args) => {
      logLines.push(args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    };
  }
});
after(async () => {
  Object.assign(logger, originalLog);
  setRazorpayClient(null);
  setGoogleVerifier(null);
  await stopTestApp();
});
beforeEach(async () => {
  await resetDb();
  sentMail = [];
  logLines = [];
  transporter.sendMail = async (options) => {
    sentMail.push(options);
    return { messageId: 'stubbed' };
  };
  setRazorpayClient({
    orders: { create: async (options) => ({ id: `order_guest${crypto.randomBytes(4).toString('hex')}`, ...options }) },
    payments: {
      fetch: async (paymentId) => {
        const order = await Order.findOne({ 'paymentDetails.razorpayOrderId': { $exists: true } }).sort({ createdAt: -1 }).lean();
        return {
          id: paymentId,
          order_id: order?.paymentDetails.razorpayOrderId,
          amount: order?.paymentDetails.razorpayAmount,
          currency: 'INR',
          status: 'captured',
          ...(paymentOverrides[paymentId] || {}),
        };
      },
    },
  });
  paymentOverrides = {};
});
let paymentOverrides = {};

let counter = 0;
const uniqueEmail = (tag = 'guest') => `${tag}.${++counter}.${crypto.randomBytes(3).toString('hex')}@example.com`;
/** A valid Indian mobile number in E.164, different each call. */
const uniquePhone = () => `+9198${String(crypto.randomInt(0, 99999999)).padStart(8, '0')}`;

const line = (product, quantity = 1) => ({ product: product._id.toString(), quantity });
const guestBody = (items, { email = uniqueEmail(), phone = uniquePhone(), ...overrides } = {}) => ({
  items,
  email,
  shippingAddress: { ...shippingAddress(), phone },
  paymentMethod: 'cod',
  ...overrides,
});
const placeGuest = (body, ip) => api(app, undefined, ip).post('/api/guest/orders').send(body);
const view = (orderId, token, ip) => api(app, undefined, ip).post('/api/guest/orders/view').send({ orderId, token });
const stockOf = async (product) => (await Product.findById(product._id).lean()).stock;

/** Places a guest order and returns its answer's order and access. */
const placedGuest = async (items, options) => {
  const res = await placeGuest(guestBody(items, options));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { order: res.body.data.order, ...res.body.data.access };
};

describe('guest orders are priced, stocked and checked like signed-in ones', () => {
  it('charges the database price, never a price sent by the client, and takes the stock', async () => {
    const product = await createProduct({ price: 1200, discount: 25, stock: 4 });
    const body = guestBody([{ ...line(product, 2), price: 1, subtotal: 2 }], { subtotal: 2, totalAmount: 2, discount: 9999 });
    const res = await placeGuest(body);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const stored = await Order.findById(res.body.data.order._id).lean();
    assert.equal(stored.items[0].price, 900);
    assert.equal(stored.subtotal, 1800);
    assert.equal(stored.discount, 0);
    assert.equal(stored.totalAmount, res.body.data.order.totalAmount);
    assert.ok(stored.totalAmount >= 1800);
    assert.equal(stored.user, undefined);
    assert.equal(stored.guest.email, body.email);
    assert.equal(stored.guest.phone, body.shippingAddress.phone);
    assert.equal(await stockOf(product), 2);
  });

  it('a guest order clears the cached product, so the shop shows the stock it took', async () => {
    const product = await createProduct({ stock: 4 });
    const read = async () => (await api(app).get(`/api/products/${product._id}`)).body.data;
    const stockIn = (data) => (data.product ?? data).stock;
    assert.equal(stockIn(await read()), 4);
    await placedGuest([line(product, 1)]);
    assert.equal(stockIn(await read()), 3);
  });

  it('quotes what the order will charge, without an account and without writing anything', async () => {
    const product = await createProduct({ price: 1000, stock: 3 });
    const res = await api(app).post('/api/guest/orders/quote').send({ items: [line(product, 2)] });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.subtotal, 2000);
    assert.equal(await Order.countDocuments(), 0);
    assert.equal(await stockOf(product), 3);
  });

  it('lets exactly one of two guests buy the last piece', async () => {
    const product = await createProduct({ stock: 1 });
    const results = await Promise.all([placeGuest(guestBody([line(product)])), placeGuest(guestBody([line(product)]))]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 400]);
    assert.equal(await stockOf(product), 0);
    assert.equal(await Order.countDocuments(), 1);
  });

  it('refuses a bad email, a bad phone, a missing address and COD above its limit, as for accounts', async () => {
    const product = await createProduct({ price: 1000, stock: 5 });
    assert.equal((await placeGuest(guestBody([line(product)], { email: 'not-an-email' }))).status, 400);
    assert.equal((await placeGuest(guestBody([line(product)], { phone: '12345' }))).status, 400);
    assert.equal((await placeGuest({ ...guestBody([line(product)]), shippingAddress: undefined })).status, 400);
    const Settings = require('../src/models/Settings');
    await Settings.create({ paymentGateways: { cod: { enabled: true, minOrderAmount: 0, maxOrderAmount: 500 } } });
    const cod = await placeGuest(guestBody([line(product)]));
    assert.equal(cod.status, 400);
    assert.equal(await Order.countDocuments(), 0);
    assert.equal(await stockOf(product), 5);
  });
});

describe('guest limits per IP, email and phone', () => {
  it('holds at most 3 open orders per email, whatever the phone, with the same generic message', async () => {
    const product = await createProduct({ stock: 20 });
    const email = uniqueEmail();
    for (let i = 0; i < 3; i++) await placedGuest([line(product)], { email });
    const fourth = await placeGuest(guestBody([line(product)], { email }));
    assert.equal(fourth.status, 429);
    assert.equal(fourth.body.message, GUEST_LIMIT);
    assert.equal(await stockOf(product), 17, 'the refused order holds no stock');
  });

  it('holds at most 3 open orders per phone, whatever the email', async () => {
    const product = await createProduct({ stock: 20 });
    const phone = uniquePhone();
    for (let i = 0; i < 3; i++) await placedGuest([line(product)], { phone });
    const fourth = await placeGuest(guestBody([line(product)], { phone }));
    assert.equal(fourth.status, 429);
    assert.equal(fourth.body.message, GUEST_LIMIT, 'the same words: the answer does not say which detail');
  });

  it('takes at most 5 orders an hour per email even when the earlier ones are no longer open', async () => {
    const product = await createProduct({ stock: 20 });
    const email = uniqueEmail();
    for (let i = 0; i < 5; i++) {
      const { order } = await placedGuest([line(product)], { email });
      await Order.updateOne({ _id: order._id }, { orderStatus: 'confirmed' });
    }
    assert.equal((await placeGuest(guestBody([line(product)], { email }))).status, 429);
  });

  it('counts again after creating, so parallel orders cannot pass the open-order limit together', async () => {
    const product = await createProduct({ stock: 20 });
    const email = uniqueEmail();
    const results = await Promise.all(Array.from({ length: 6 }, () => placeGuest(guestBody([line(product)], { email }))));
    const statuses = results.map((r) => r.status);
    assert.equal(statuses.filter((s) => s === 201).length, 3, statuses.join(','));
    assert.equal(statuses.filter((s) => s === 429).length, 3);
    assert.equal(await Order.countDocuments({ 'guest.email': email }), 3);
    assert.equal(await stockOf(product), 17, 'stock of every removed order is given back');
  });

  it('takes at most 10 guest orders an hour from one client address', async () => {
    const product = await createProduct({ stock: 30 });
    const ip = nextIp();
    for (let i = 0; i < 10; i++) assert.equal((await placeGuest(guestBody([line(product)]), ip)).status, 201);
    assert.equal((await placeGuest(guestBody([line(product)]), ip)).status, 429);
  });
});

describe('private order links', () => {
  it('a link token is 256 random bits; only its SHA-256 is stored and no answer or query carries the hash', async () => {
    const product = await createProduct();
    const { order, orderId, token } = await placedGuest([line(product)]);
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.ok(Buffer.from(token, 'base64url').length >= 16);
    const raw = await Order.collection.findOne({ _id: new (require('mongoose').Types.ObjectId)(orderId) });
    assert.ok(!JSON.stringify(raw).includes(token), 'the token itself is never stored');
    assert.equal(raw.guestAccess.length, 1);
    assert.equal(raw.guestAccess[0].hash, crypto.createHash('sha256').update(token).digest('hex'));
    assert.equal(order.guestAccess, undefined);
    assert.equal((await Order.findById(orderId).lean()).guestAccess, undefined, 'select: false');
    const expiresInDays = (raw.guestAccess[0].expiresAt - raw.guestAccess[0].createdAt) / 86400000;
    assert.equal(expiresInDays, LINK_TTL_DAYS);
    assert.ok(LINK_TTL_DAYS >= 90);
  });

  it('opens the order only with its id AND its token; anything else is the same 404 or a 400', async () => {
    const product = await createProduct();
    const a = await placedGuest([line(product)]);
    const b = await placedGuest([line(product)]);

    const ok = await view(a.orderId, a.token);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.order.orderNumber, a.order.orderNumber);
    const shown = JSON.stringify(ok.body);
    for (const internal of ['guestAccess', 'couponKeys', '"user"', 'guest', 'paymentDetails', 'note']) {
      assert.ok(!shown.includes(internal), `no ${internal} in the answer`);
    }

    const wrong = await view(a.orderId, b.token);
    const unknown = await view('64b7f0f0f0f0f0f0f0f0f0f0', a.token);
    const garbage = await view(a.orderId, 'x'.repeat(43));
    assert.equal(wrong.status, 404);
    assert.equal(unknown.status, 404);
    assert.equal(garbage.status, 404);
    assert.equal(wrong.body.message, unknown.body.message);
    assert.equal((await api(app).post('/api/guest/orders/view').send({ orderId: a.orderId })).status, 400, 'no token');
    assert.equal((await api(app).post('/api/guest/orders/view').send({ token: a.token })).status, 400, 'no id');
  });

  it('a link stops working once it expires', async () => {
    const product = await createProduct();
    const { orderId, token } = await placedGuest([line(product)]);
    await Order.collection.updateOne({ _id: new (require('mongoose').Types.ObjectId)(orderId) }, { $set: { 'guestAccess.0.expiresAt': new Date(Date.now() - 1000) } });
    assert.equal((await view(orderId, token)).status, 404);
  });

  it('compares the token with every stored hash in constant time', () => {
    const real = crypto.timingSafeEqual;
    let calls = 0;
    crypto.timingSafeEqual = (x, y) => {
      calls += 1;
      return real(x, y);
    };
    try {
      const entries = [issueGuestToken(), issueGuestToken(), issueGuestToken()];
      const order = { guestAccess: entries.map((e) => e.entry) };
      assert.equal(tokenOpensOrder(order, entries[0].token), true);
      assert.equal(calls, 3, 'every entry is compared, with no early exit');
      assert.equal(tokenOpensOrder(order, issueGuestToken().token), false);
    } finally {
      crypto.timingSafeEqual = real;
    }
  });

  it('a customer account cannot read a guest order by its id', async () => {
    const product = await createProduct();
    const { orderId } = await placedGuest([line(product)]);
    const stranger = await createUser();
    assert.equal((await api(app, stranger.token).get(`/api/orders/${orderId}`)).status, 403);
    assert.equal((await api(app, stranger.token).get(`/api/payment/status/${orderId}`)).status, 404);
  });

  it('limits link lookups per client address', async () => {
    const product = await createProduct();
    const { orderId, token } = await placedGuest([line(product)]);
    const ip = nextIp();
    for (let i = 0; i < 60; i++) await view(orderId, 'y'.repeat(43), ip);
    assert.equal((await view(orderId, token, ip)).status, 429);
  });

  it('never writes a token, an email or a phone to the logs', async () => {
    const product = await createProduct();
    const email = uniqueEmail('privacy');
    const phone = uniquePhone();
    const { orderId, token, order } = await placedGuest([line(product)], { email, phone });
    await view(orderId, token);
    await view(orderId, 'z'.repeat(43));
    await api(app).post('/api/guest/orders/find').send({ email, orderNumber: order.orderNumber });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const logs = logLines.join('\n');
    assert.ok(!logs.includes(token), 'no token');
    assert.ok(!logs.includes(email), 'no email');
    assert.ok(!logs.includes(phone) && !logs.includes(phone.slice(3)), 'no phone');
  });
});

describe('guest payments', () => {
  const sign = (razorpayOrderId, paymentId, secret = process.env.RAZORPAY_KEY_SECRET) =>
    crypto.createHmac('sha256', secret).update(`${razorpayOrderId}|${paymentId}`).digest('hex');

  const startGuestPayment = async (price = 1500) => {
    const product = await createProduct({ price, stock: 5 });
    const placed = await placedGuest([line(product)], { paymentMethod: 'razorpay' });
    const res = await api(app).post('/api/guest/payment/create-order').send({ orderId: placed.orderId, token: placed.token });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return { ...placed, razorpayOrderId: res.body.data.id, amount: res.body.data.amount };
  };
  const verify = (placed, paymentId, overrides = {}) =>
    api(app).post('/api/guest/payment/verify').send({
      orderId: placed.orderId,
      token: placed.token,
      razorpay_order_id: placed.razorpayOrderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: sign(placed.razorpayOrderId, paymentId),
      ...overrides,
    });

  it('starts the payment for the order total only with the order link; the id alone opens nothing', async () => {
    const product = await createProduct({ price: 1500, stock: 5 });
    const placed = await placedGuest([line(product)], { paymentMethod: 'razorpay' });
    assert.equal((await api(app).post('/api/guest/payment/create-order').send({ orderId: placed.orderId })).status, 400);
    assert.equal((await api(app).post('/api/guest/payment/create-order').send({ orderId: placed.orderId, token: 'a'.repeat(43) })).status, 404);
    assert.equal((await api(app).post('/api/payment/create-order').send({ orderId: placed.orderId })).status, 401);
    const stranger = await createUser();
    assert.equal((await api(app, stranger.token).post('/api/payment/create-order').send({ orderId: placed.orderId })).status, 403);

    const res = await api(app).post('/api/guest/payment/create-order').send({ orderId: placed.orderId, token: placed.token, amount: 1 });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.amount, Math.round(placed.order.totalAmount * 100));
  });

  it('marks a guest order paid on a valid signature for its own Razorpay order, once', async () => {
    const placed = await startGuestPayment();
    const res = await verify(placed, 'pay_guest1');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const stored = await Order.findById(placed.orderId).lean();
    assert.equal(stored.paymentStatus, 'completed');
    assert.equal(stored.paymentDetails.razorpayPaymentId, 'pay_guest1');
    // Replayed after a refund: never paid again
    await Order.updateOne({ _id: placed.orderId }, { paymentStatus: 'refunded' });
    assert.equal((await verify(placed, 'pay_guest1')).status, 409);
    assert.equal((await Order.findById(placed.orderId).lean()).paymentStatus, 'refunded');
  });

  it('refuses a forged signature, another Razorpay order, a wrong amount or currency, and another order\'s link', async () => {
    const placed = await startGuestPayment();
    const other = await startGuestPayment();
    assert.equal((await verify(placed, 'pay_x', { razorpay_signature: sign(placed.razorpayOrderId, 'pay_x', 'wrong') })).status, 400);
    assert.equal(
      (await verify(placed, 'pay_y', { razorpay_order_id: 'order_attacker', razorpay_signature: sign('order_attacker', 'pay_y') })).status,
      400
    );
    paymentOverrides.pay_small = { amount: 100, order_id: placed.razorpayOrderId };
    paymentOverrides.pay_usd = { currency: 'USD', order_id: placed.razorpayOrderId, amount: placed.amount };
    assert.equal((await verify(placed, 'pay_small')).status, 400);
    assert.equal((await verify(placed, 'pay_usd')).status, 400);
    assert.equal((await verify(placed, 'pay_z', { token: other.token })).status, 404);
    assert.equal((await verify(placed, 'pay_z', { token: undefined })).status, 400);
    assert.equal((await Order.findById(placed.orderId).lean()).paymentStatus, 'pending');
  });

  it('the Razorpay webhook marks a guest order paid', async () => {
    const placed = await startGuestPayment();
    const raw = `{"event":"payment.captured","payload":{"payment":{"entity":{"id":"pay_hookguest","order_id":"${placed.razorpayOrderId}","amount":${placed.amount},"currency":"INR","status":"captured"}}}}`;
    const signature = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(raw).digest('hex');
    const res = await request(app).post('/api/payment/webhook').set('Content-Type', 'application/json').set('X-Razorpay-Signature', signature).send(raw);
    assert.equal(res.status, 200);
    const stored = await Order.findById(placed.orderId).lean();
    assert.equal(stored.paymentStatus, 'completed');
    assert.equal(stored.paymentDetails.confirmedBy, 'webhook');
  });

  it('an unpaid online guest order cannot be shipped by the shop', async () => {
    const placed = await startGuestPayment();
    const admin = await createUser({ role: 'admin' });
    assert.equal((await api(app, admin.token).put(`/api/orders/${placed.orderId}/status`).send({ status: 'shipped' })).status, 409);
  });
});

describe('guest orders and accounts', () => {
  it('an email with an account is taken without saying so, and the order is not attached to it', async () => {
    const product = await createProduct({ stock: 10 });
    const { user } = await createUser({ email: 'existing.shopper@example.com' });
    const withAccount = await placeGuest(guestBody([line(product)], { email: 'existing.shopper@example.com' }));
    const without = await placeGuest(guestBody([line(product)], { email: uniqueEmail() }));
    assert.equal(withAccount.status, 201);
    assert.equal(withAccount.body.message, without.body.message);
    assert.deepEqual(Object.keys(withAccount.body.data).sort(), Object.keys(without.body.data).sort());
    assert.deepEqual(Object.keys(withAccount.body.data.order).sort(), Object.keys(without.body.data.order).sort());
    assert.equal((await Order.findById(withAccount.body.data.order._id).lean()).user, undefined);
    assert.equal((await api(app, (await createUser()).token).get('/api/orders/my-orders')).body.data.orders.length, 0);
    void user;
  });

  it('registering with the email links nothing; verifying it links the guest orders', async () => {
    const product = await createProduct({ stock: 10 });
    const email = uniqueEmail('later');
    const { orderId } = await placedGuest([line(product)], { email });
    const register = await api(app).post('/api/auth/register').send({ fullName: 'Asha Rao', email, password: 'Kesar-Jhumka-26!x' });
    assert.equal(register.status, 201);
    assert.equal(register.body.data.user.isVerified, false);
    assert.equal((await Order.findById(orderId).lean()).user, undefined, 'registering is not proof of the email');
    const login = await api(app).post('/api/auth/login').send({ email, password: 'Kesar-Jhumka-26!x' });
    assert.equal(login.status, 200);
    assert.equal((await Order.findById(orderId).lean()).user, undefined, 'an unverified sign-in is not proof either');

    await User.updateOne(
      { email },
      { verificationToken: hashToken('verify-me-token'), verificationTokenExpires: new Date(Date.now() + 3600000), verificationEmail: email }
    );
    assert.equal((await api(app).get('/api/auth/verify-email/verify-me-token')).status, 200);
    const linked = await Order.findById(orderId).lean();
    assert.equal(String(linked.user), register.body.data.user.id);
    assert.ok(linked.guestLinkedAt instanceof Date);
    const mine = await api(app, login.body.data.token).get('/api/orders/my-orders');
    assert.equal(mine.body.data.orders.length, 1);
  });

  it('a verified account signing in gets the guest orders with exactly its email, and no others', async () => {
    const product = await createProduct({ stock: 10 });
    const { user } = await createUser({ email: 'meera@example.com' });
    const same = await placedGuest([line(product)], { email: 'Meera@Example.com' });
    const tagged = await placedGuest([line(product)], { email: 'meera+gift@example.com' });
    const login = await api(app).post('/api/auth/login').send({ email: 'meera@example.com', password: 'Kesar-Jhumka-26' });
    assert.equal(login.status, 200);
    assert.equal(String((await Order.findById(same.orderId).lean()).user), String(user._id));
    assert.equal((await Order.findById(tagged.orderId).lean()).user, undefined, 'a +tag on another domain is another address');
    // The private link keeps working once linked
    assert.equal((await view(same.orderId, same.token)).status, 200);
  });

  it('Google sign-in links guest orders placed with the same Gmail address', async () => {
    process.env.GOOGLE_CLIENT_ID = 'dummy-client-id.apps.googleusercontent.com';
    setGoogleVerifier(async (idToken, audience) => ({
      iss: 'https://accounts.google.com',
      aud: audience,
      exp: Math.floor(Date.now() / 1000) + 3600,
      email_verified: true,
      sub: 'g-guest-1',
      email: 'priya.nair@gmail.com',
      name: 'Priya Nair',
    }));
    try {
      const product = await createProduct({ stock: 10 });
      const { orderId } = await placedGuest([line(product)], { email: 'Priya.Nair@gmail.com' });
      const res = await api(app).post('/api/auth/google').send({ credential: 'google-id-token-guest-xxxxxxxxxx' });
      assert.equal(res.status, 200);
      assert.equal(String((await Order.findById(orderId).lean()).user), String(res.body.data.user.id));
    } finally {
      setGoogleVerifier(null);
      delete process.env.GOOGLE_CLIENT_ID;
    }
  });
});

describe('coupons per guest', () => {
  const oncePerCustomer = () =>
    Coupon.create({
      code: `ONCE${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      discountType: 'fixed',
      discountValue: 100,
      validUntil: new Date(Date.now() + 86400000),
      usageLimitPerUser: 1,
    });

  it('a guest cannot use a once-per-customer coupon again by changing only the email or only the phone', async () => {
    const product = await createProduct({ price: 1000, stock: 20 });
    const coupon = await oncePerCustomer();
    const email = uniqueEmail();
    const phone = uniquePhone();
    const first = await placeGuest(guestBody([line(product)], { email, phone, couponCode: coupon.code }));
    assert.equal(first.status, 201);
    assert.equal(first.body.data.order.discount, 100);

    const samePhone = await placeGuest(guestBody([line(product)], { phone, couponCode: coupon.code }));
    const sameEmail = await placeGuest(guestBody([line(product)], { email, couponCode: coupon.code }));
    assert.equal(samePhone.status, 400);
    assert.equal(sameEmail.status, 400);
    const quote = await api(app).post('/api/guest/orders/quote').send({ items: [line(product)], couponCode: coupon.code, phone });
    assert.equal(quote.status, 400);
    assert.equal(quote.body.errors[0].field, 'couponCode');
    assert.equal((await placeGuest(guestBody([line(product)], { couponCode: coupon.code }))).status, 201, 'a new customer may');
  });

  it('a guest is refused a coupon an account with the same email or the same order phone already used', async () => {
    const product = await createProduct({ price: 1000, stock: 20 });
    const coupon = await oncePerCustomer();
    const buyer = await createUser({ email: 'coupon.user@example.com' });
    const phone = uniquePhone();
    const signedIn = await api(app, buyer.token)
      .post('/api/orders')
      .send(orderBody([line(product)], { couponCode: coupon.code, shippingAddress: { ...shippingAddress(), phone } }));
    assert.equal(signedIn.status, 201);
    assert.equal((await placeGuest(guestBody([line(product)], { email: 'coupon.user@example.com', couponCode: coupon.code }))).status, 400);
    assert.equal((await placeGuest(guestBody([line(product)], { phone, couponCode: coupon.code }))).status, 400);
  });

  it('an account is refused a coupon its email already used as a guest; other accounts are counted as before', async () => {
    const product = await createProduct({ price: 1000, stock: 20 });
    const coupon = await oncePerCustomer();
    const sharedPhone = uniquePhone();
    await placedGuest([line(product)], { email: 'was.guest@example.com', couponCode: coupon.code });
    const later = await createUser({ email: 'was.guest@example.com' });
    const validate = await api(app, later.token).post('/api/coupons/validate').send({ code: coupon.code, orderAmount: 1000 });
    assert.equal(validate.status, 400);
    const order = await api(app, later.token).post('/api/orders').send(orderBody([line(product)], { couponCode: coupon.code }));
    assert.equal(order.status, 400);
    // Two accounts with one phone: signed-in customers are counted by account, as before
    const a = await createUser();
    const b = await createUser();
    for (const buyer of [a, b]) {
      const res = await api(app, buyer.token)
        .post('/api/orders')
        .send(orderBody([line(product)], { couponCode: coupon.code, shippingAddress: { ...shippingAddress(), phone: sharedPhone } }));
      assert.equal(res.status, 201, JSON.stringify(res.body));
    }
  });

  it('cancelling a guest order gives back exactly the uses it counted, even after it was linked', async () => {
    const product = await createProduct({ price: 1000, stock: 20 });
    const coupon = await oncePerCustomer();
    const email = 'cancel.me@example.com';
    const { orderId } = await placedGuest([line(product)], { email, couponCode: coupon.code });
    const { user, token } = await createUser({ email });
    // Signing in links the guest order to the account, which never counted the coupon itself
    await api(app).post('/api/auth/login').send({ email, password: 'Kesar-Jhumka-26' });
    assert.equal(String((await Order.findById(orderId).lean()).user), String(user._id), 'linked');
    const admin = await createUser({ role: 'admin' });
    assert.equal((await api(app, admin.token).put(`/api/orders/${orderId}/status`).send({ status: 'cancelled' })).status, 200);
    assert.equal((await Coupon.findById(coupon._id).lean()).usedCount, 0);
    const CouponUse = require('../src/models/CouponUse');
    assert.deepEqual((await CouponUse.find({ coupon: coupon._id }).lean()).map((u) => u.count), [0, 0]);
    const CouponRedemption = require('../src/models/CouponRedemption');
    assert.equal(await CouponRedemption.countDocuments({ coupon: coupon._id }), 0, 'no account count was touched');
    assert.equal((await api(app, token).post('/api/coupons/validate').send({ code: coupon.code, orderAmount: 1000 })).status, 200);
  });
});

describe('Find my order', () => {
  const find = (body, ip) => api(app, undefined, ip).post('/api/guest/orders/find').send(body);
  const waitForMail = async (count = 1) => {
    for (let i = 0; i < 50 && sentMail.length < count; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  };

  it('emails a new working link when the email and order number match; the answer is the same either way', async () => {
    const product = await createProduct();
    const email = uniqueEmail('finder');
    const { order, orderId, token } = await placedGuest([line(product)], { email });
    await waitForMail();
    sentMail = [];

    const match = await find({ email: email.toUpperCase(), orderNumber: order.orderNumber.toLowerCase() });
    const wrongEmail = await find({ email: uniqueEmail(), orderNumber: order.orderNumber });
    const wrongNumber = await find({ email, orderNumber: 'VJ0000NOTANORDER' });
    assert.equal(match.status, 200);
    assert.deepEqual(wrongEmail.body, match.body);
    assert.deepEqual(wrongNumber.body, match.body);
    await waitForMail();
    assert.equal(sentMail.length, 1);
    assert.equal(sentMail[0].to, email);
    const link = /href="([^"]*\/order-status#[^"]+)"/.exec(sentMail[0].html)[1];
    const [newId, newToken] = link.split('#')[1].split('.');
    assert.equal(newId, orderId);
    assert.notEqual(newToken, token);
    assert.equal((await view(newId, newToken)).status, 200);
    assert.equal((await view(orderId, token)).status, 200, 'the earlier link still works');
  });

  it('never sends for an account order, and sends at most 5 an hour to one email', async () => {
    const product = await createProduct({ stock: 10 });
    const buyer = await createUser();
    const accountOrder = await api(app, buyer.token).post('/api/orders').send(orderBody([line(product)]));
    await find({ email: buyer.user.email, orderNumber: accountOrder.body.data.order.orderNumber });
    const email = uniqueEmail('flood');
    const { order } = await placedGuest([line(product)], { email });
    await waitForMail();
    sentMail = [];
    for (let i = 0; i < 7; i++) assert.equal((await find({ email, orderNumber: order.orderNumber })).status, 200);
    await waitForMail(5);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(sentMail.length, 5);
  });
});

describe('when mail is not configured', () => {
  it('still answers with the link for the thank-you page, and logs loudly that nothing was emailed', async () => {
    const product = await createProduct();
    const saved = process.env.EMAIL_USER;
    delete process.env.EMAIL_USER;
    try {
      const { token, order } = await placedGuest([line(product)]);
      assert.match(token, /^[A-Za-z0-9_-]{43}$/);
      assert.equal(sentMail.length, 0);
      assert.ok(logLines.some((l) => l.includes(order.orderNumber) && l.includes('NOT emailed')), logLines.join('\n'));
      assert.ok(!logLines.join('\n').includes(token));
    } finally {
      process.env.EMAIL_USER = saved;
    }
  });
});

describe('the shop and guest orders', () => {
  it('lists a guest order with its email and phone, finds it by email, and can send the link again', async () => {
    const product = await createProduct();
    const email = uniqueEmail('admin-view');
    const { orderId } = await placedGuest([line(product)], { email });
    const admin = await createUser({ role: 'admin' });
    const staff = await createUser({ role: 'staff' });
    const customer = await createUser();

    const list = await api(app, admin.token).get(`/api/orders?search=${encodeURIComponent(email)}`);
    assert.equal(list.status, 200);
    assert.equal(list.body.data.orders.length, 1);
    assert.equal(list.body.data.orders[0].guest.email, email);
    assert.ok(list.body.data.orders[0].guest.phone.startsWith('+91'));
    assert.ok(!JSON.stringify(list.body).includes('guestAccess'));
    const detail = await api(app, admin.token).get(`/api/orders/${orderId}`);
    assert.equal(detail.body.data.order.guest.email, email);
    assert.equal(detail.body.data.order.guestAccess, undefined);

    sentMail = [];
    assert.equal((await api(app, customer.token).post(`/api/orders/${orderId}/guest-link`)).status, 403);
    const resend = await api(app, staff.token).post(`/api/orders/${orderId}/guest-link`);
    assert.equal(resend.status, 200);
    assert.ok(!/[A-Za-z0-9_-]{43}/.test(JSON.stringify(resend.body)), 'the link is never in the answer');
    assert.equal(sentMail.length, 1);
    assert.equal(sentMail[0].to, email);

    const accountOrder = await api(app, customer.token).post('/api/orders').send(orderBody([line(product)]));
    assert.equal((await api(app, admin.token).post(`/api/orders/${accountOrder.body.data.order._id}/guest-link`)).status, 400);
  });

  it('sends a guest shipping updates at the email it gave', async () => {
    const product = await createProduct();
    const email = uniqueEmail('shipped');
    const { orderId } = await placedGuest([line(product)], { email });
    const admin = await createUser({ role: 'admin' });
    sentMail = [];
    assert.equal((await api(app, admin.token).put(`/api/orders/${orderId}/status`).send({ status: 'shipped' })).status, 200);
    for (let i = 0; i < 50 && sentMail.length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(sentMail[0]?.to, email);
  });
});

describe('guest routes refuse cross-site requests', () => {
  it('takes JSON only: a form or text/plain body is refused with 415', async () => {
    const product = await createProduct();
    const body = JSON.stringify(guestBody([line(product)]));
    const plain = await request(app).post('/api/guest/orders').set('X-Forwarded-For', nextIp()).set('Content-Type', 'text/plain').send(body);
    const form = await request(app).post('/api/guest/orders/find').set('X-Forwarded-For', nextIp()).type('form').send({ email: 'a@example.com', orderNumber: 'VJ1234' });
    assert.equal(plain.status, 415);
    assert.equal(form.status, 415);
    assert.equal(await Order.countDocuments(), 0);
  });

  it('applies the CORS allow-list: another site\'s page is refused, the shop\'s own is let through', async () => {
    const product = await createProduct();
    const evil = await request(app)
      .post('/api/guest/orders')
      .set('X-Forwarded-For', nextIp())
      .set('Origin', 'https://evil.example')
      .send(guestBody([line(product)]));
    assert.equal(evil.status, 403);
    assert.equal(await Order.countDocuments(), 0);
    const own = await request(app)
      .post('/api/guest/orders')
      .set('X-Forwarded-For', nextIp())
      .set('Origin', 'https://vasukriti.store')
      .send(guestBody([line(product)]));
    assert.equal(own.status, 201);
    assert.equal(own.headers['access-control-allow-origin'], 'https://vasukriti.store');
  });
});
