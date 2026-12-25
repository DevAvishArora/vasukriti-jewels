const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  startTestApp,
  stopTestApp,
  resetDb,
  api,
  createUser,
  createProduct,
  shippingAddress,
} = require('./helpers/setup');

const User = require('../src/models/User');
const Order = require('../src/models/Order');
const transporter = require('../src/config/email');

let app;
let sendMail;

before(async () => {
  app = await startTestApp();
  sendMail = transporter.sendMail;
});
after(stopTestApp);
beforeEach(async () => {
  await resetDb();
  transporter.sendMail = sendMail;
  delete process.env.AUTO_VERIFY_EMAIL;
});

const register = (body) =>
  api(app)
    .post('/api/auth/register')
    .send({ fullName: 'QA Person', password: 'Kesar-Jhumka-26', ...body });

describe('BE-10 email addresses', () => {
  it('registers plus-addresses and long TLDs', async () => {
    const plus = await register({ email: 'qa-a+1798026913852@example.com' });
    const longTld = await register({ email: 'owner@vasukriti.store' });

    assert.equal(plus.status, 201);
    assert.equal(plus.body.data.user.email, 'qa-a+1798026913852@example.com');
    assert.equal(longTld.status, 201);
  });

  it('refuses an invalid email with 400, not 500', async () => {
    const res = await register({ email: 'not-an-email' });
    assert.equal(res.status, 400);
    assert.equal(res.body.errors[0].field, 'email');
  });
});

describe('BE-12 registration speed and AUTO_VERIFY_EMAIL', () => {
  it('answers quickly while the mail server hangs', async () => {
    let sendAttempts = 0;
    transporter.sendMail = () => {
      sendAttempts += 1;
      return new Promise(() => {}); // never settles
    };

    const started = Date.now();
    const res = await register({ email: 'slowmail@example.com' });
    const elapsed = Date.now() - started;

    assert.equal(res.status, 201);
    assert.ok(elapsed < 2000, `register took ${elapsed} ms`);
    assert.equal(res.body.data.user.isVerified, false);
    // Both sends were started in the background (each first reads the contact details from Settings)
    for (let i = 0; i < 50 && sendAttempts < 2; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(sendAttempts, 2);
  });

  it('marks new accounts verified when AUTO_VERIFY_EMAIL=true outside production', async () => {
    process.env.AUTO_VERIFY_EMAIL = 'true';
    const res = await register({ email: 'auto@example.com' });

    assert.equal(res.status, 201);
    assert.equal(res.body.data.user.isVerified, true);
    assert.equal((await User.findOne({ email: 'auto@example.com' })).isVerified, true);
  });

  it('ignores AUTO_VERIFY_EMAIL in production', async () => {
    process.env.AUTO_VERIFY_EMAIL = 'true';
    process.env.NODE_ENV = 'production';
    let res;
    try {
      res = await register({ email: 'prod@example.com' });
    } finally {
      process.env.NODE_ENV = 'test';
    }

    assert.equal(res.status, 201);
    assert.equal(res.body.data.user.isVerified, false);
  });
});

describe('BE-24 forgot-password', () => {
  it('answers the same for unknown and known accounts, even when mail fails', async () => {
    const { user } = await createUser();
    transporter.sendMail = async () => {
      throw new Error('SMTP down');
    };

    const unknown = await api(app).post('/api/auth/forgot-password').send({ email: 'nobody@example.com' });
    const known = await api(app).post('/api/auth/forgot-password').send({ email: user.email });

    assert.equal(unknown.status, 200);
    assert.equal(known.status, 200);
    assert.deepEqual(known.body, unknown.body);
  });
});

describe('BE-35 and BE-22 profile', () => {
  it('never returns token fields', async () => {
    const res = await register({ email: 'tokens@example.com' });
    const profile = await api(app, res.body.data.token).get('/api/users/profile');

    assert.equal(profile.status, 200);
    assert.equal(profile.body.data.user.verificationToken, undefined);
    assert.equal(profile.body.data.user.verificationTokenExpires, undefined);
    assert.equal(profile.body.data.user.password, undefined);
  });

  it('requires re-verification after an email change and normalises the address', async () => {
    const { user, token } = await createUser({ isVerified: true });

    const same = await api(app, token).put('/api/users/profile').send({ fullName: 'Renamed', email: user.email });
    assert.equal(same.status, 200);
    assert.equal(same.body.data.user.isVerified, true);

    const noPassword = await api(app, token).put('/api/users/profile').send({ email: 'other@example.com' });
    assert.equal(noPassword.status, 400);
    const wrongPassword = await api(app, token)
      .put('/api/users/profile')
      .send({ email: 'other@example.com', currentPassword: 'not-it' });
    assert.equal(wrongPassword.status, 401);
    assert.equal((await User.findById(user._id)).email, user.email);

    const changed = await api(app, token)
      .put('/api/users/profile')
      .send({ email: '  New.Address@Example.com ', currentPassword: 'Kesar-Jhumka-26' });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.data.user.email, 'new.address@example.com');
    assert.equal(changed.body.data.user.isVerified, false);

    // and so cannot order until it is verified again
    const product = await createProduct();
    const order = await api(app, token)
      .post('/api/orders')
      .send({
        items: [{ product: product._id.toString(), quantity: 1 }],
        shippingAddress: shippingAddress(),
        paymentMethod: 'cod',
      });
    assert.equal(order.status, 403);
  });
});

describe('BE-17 staff role', () => {
  it('lets an admin create staff, who can run orders but not manage users or settings', async () => {
    const admin = await createUser({ role: 'admin' });

    const created = await api(app, admin.token).post('/api/users').send({
      fullName: 'Shop Staff',
      email: 'staff@example.com',
      password: 'Kesar-Jhumka-26',
      role: 'staff',
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.data.role, 'staff');
    assert.equal(created.body.data.isVerified, true);

    const { token: staffToken } = await createUser({ role: 'staff' });
    assert.equal((await api(app, staffToken).get('/api/orders')).status, 200);
    assert.equal((await api(app, staffToken).get('/api/users')).status, 403);
    assert.equal((await api(app, staffToken).get('/api/settings')).status, 403);
  });

  it('refuses an unknown role with 400', async () => {
    const admin = await createUser({ role: 'admin' });
    const res = await api(app, admin.token).post('/api/users').send({
      fullName: 'Someone',
      email: 'someone@example.com',
      password: 'Kesar-Jhumka-26',
      role: 'owner',
    });
    assert.equal(res.status, 400);
  });
});

describe('BE-18 uploads', () => {
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(32),
  ]);

  it('refuses customers with 403', async () => {
    const { token } = await createUser();
    const res = await api(app, token)
      .post('/api/upload/image')
      .attach('image', png, { filename: 'ring.png', contentType: 'image/png' });
    assert.equal(res.status, 403);
  });

  it('refuses SVG, bytes that are not an image, and unknown folders', async () => {
    const admin = await createUser({ role: 'admin' });
    const adminApi = api(app, admin.token);

    const svg = await adminApi
      .post('/api/upload/image')
      .attach('image', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), {
        filename: 'x.svg',
        contentType: 'image/svg+xml',
      });
    const disguised = await adminApi
      .post('/api/upload/image')
      .attach('image', Buffer.from('<html><script>alert(1)</script></html>'), {
        filename: 'x.png',
        contentType: 'image/png',
      });
    const folder = await adminApi
      .post('/api/upload/image')
      .field('folder', '../../other-brand')
      .attach('image', png, { filename: 'ring.png', contentType: 'image/png' });

    assert.equal(svg.status, 400);
    assert.equal(disguised.status, 400);
    assert.equal(folder.status, 400);
    assert.equal(folder.body.message, 'Invalid upload folder');
  });
});

describe('BE-11 revenue', () => {
  it('counts paid online orders and delivered COD orders, not cancelled or unpaid ones', async () => {
    const admin = await createUser({ role: 'admin' });
    const { user } = await createUser();
    const product = await createProduct();
    const base = {
      user: user._id,
      items: [{ product: product._id, name: 'Ring', image: '', price: 1000, quantity: 1, subtotal: 1000 }],
      shippingAddress: shippingAddress(),
      subtotal: 1000,
    };
    await Order.create([
      { ...base, orderNumber: 'VJT1', paymentMethod: 'razorpay', paymentStatus: 'completed', totalAmount: 1000 },
      { ...base, orderNumber: 'VJT2', paymentMethod: 'cod', orderStatus: 'delivered', paymentStatus: 'completed', totalAmount: 2000 },
      { ...base, orderNumber: 'VJT3', paymentMethod: 'cod', orderStatus: 'pending', totalAmount: 4000 },
      { ...base, orderNumber: 'VJT4', paymentMethod: 'razorpay', paymentStatus: 'completed', orderStatus: 'cancelled', totalAmount: 8000 },
    ]);

    const res = await api(app, admin.token).get('/api/analytics/dashboard');

    assert.equal(res.status, 200);
    assert.equal(res.body.data.revenue.total, 3000);
    assert.equal(res.body.data.revenue.orders, 2);
  });
});

describe('BE-27 page content', () => {
  it('lists pages for admins only and never shows the editor publicly', async () => {
    const PageContent = require('../src/models/PageContent');
    const admin = await createUser({ role: 'admin' });
    await PageContent.create({ page: 'about', title: 'About us', isActive: true, lastUpdatedBy: admin.user._id });

    const list = await api(app).get('/api/page-content');
    const adminList = await api(app, admin.token).get('/api/page-content');
    const about = await api(app).get('/api/page-content/about');

    assert.equal(list.status, 401);
    assert.equal(adminList.status, 200);
    assert.equal(about.status, 200);
    assert.equal(about.body.data.lastUpdatedBy, undefined);
  });
});

describe('Security review: names in emails and verification email budget', () => {
  it('refuses markup and links in full names at signup and in the profile', async () => {
    const markup = await register({ email: 'markup@example.com', fullName: '<a href=x>Win</a>' });
    const link = await register({ email: 'link@example.com', fullName: 'Claim prize at evil.com/now' });
    const plain = await register({ email: 'plain@example.com', fullName: "Anne-Marie D'Souza" });
    assert.equal(markup.status, 400);
    assert.equal(link.status, 400);
    assert.equal(plain.status, 201);

    const profile = await api(app, plain.body.data.token)
      .put('/api/users/profile')
      .send({ fullName: 'Visit https://phish.example' });
    assert.equal(profile.status, 400);
  });

  it('HTML-escapes user values in email templates', () => {
    const templates = require('../src/utils/emailTemplates');
    const html = templates.emailVerificationTemplate('https://shop.example/verify?token=a&b=1', '<script>x</script>');
    assert.ok(!html.includes('<script>x</script>'));
    assert.ok(html.includes('&lt;script&gt;x&lt;/script&gt;'));
  });

  it('shares one per-user budget of 5 verification emails between resend and email changes', async () => {
    const { token } = await createUser({ isVerified: false });
    const userApi = api(app, token);
    for (let i = 0; i < 3; i++) {
      assert.equal((await userApi.post('/api/auth/resend-verification')).status, 200);
    }
    for (let i = 0; i < 2; i++) {
      const res = await userApi
        .put('/api/users/profile')
        .send({ email: `changed${i}@example.com`, currentPassword: 'Kesar-Jhumka-26' });
      assert.equal(res.status, 200);
    }
    const blocked = await userApi
      .put('/api/users/profile')
      .send({ email: 'changed9@example.com', currentPassword: 'Kesar-Jhumka-26' });
    assert.equal(blocked.status, 429);
    assert.equal((await userApi.post('/api/auth/resend-verification')).status, 429);
    // Profile edits that keep the email are not limited
    assert.equal((await userApi.put('/api/users/profile').send({ fullName: 'Still Fine' })).status, 200);
  });

  it('keeps customer status changes admin-only', async () => {
    const staff = await createUser({ role: 'staff' });
    const admin = await createUser({ role: 'admin' });
    const { user: customer } = await createUser();

    const asStaff = await api(app, staff.token).put(`/api/customers/${customer._id}/status`).send({ isActive: false });
    const asAdmin = await api(app, admin.token).put(`/api/customers/${customer._id}/status`).send({ isActive: false });
    assert.equal(asStaff.status, 403);
    assert.equal(asAdmin.status, 200);
  });
});
