/**
 * Request bodies cannot write fields the route does not own.
 * - Any key starting with '$' (a MongoDB operator) or containing '.' (a sub-document path), at any
 *   depth, is refused with 400 on every route (middleware/rejectOperatorKeys.middleware.js).
 * - Edits of products, categories, CMS content and settings take an allowlist of fields; other
 *   keys (ids, timestamps, slug, rating, view counts, unknown fields) are ignored, so the admin
 *   forms, which send back the whole document they loaded, keep working.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, stopTestApp, resetDb, api, createUser, createProduct, createCategory } = require('./helpers/setup');

const Product = require('../src/models/Product');
const Category = require('../src/models/Category');
const FAQ = require('../src/models/FAQ');
const HeroSection = require('../src/models/HeroSection');
const PromotionalBar = require('../src/models/PromotionalBar');
const Coupon = require('../src/models/Coupon');
const User = require('../src/models/User');
const Settings = require('../src/models/Settings');

let app;
let admin;
let staff;
let customer;

before(async () => {
  app = await startTestApp();
  await resetDb();
  admin = await createUser({ role: 'admin' });
  staff = await createUser({ role: 'staff' });
  customer = await createUser();
});
after(stopTestApp);
beforeEach(() => resetDb({ keep: ['users'] }));

describe("'$' and '.' keys are refused everywhere", () => {
  it('refuses operator and dotted keys in a product edit with 400 and changes nothing', async () => {
    const product = await createProduct({ stock: 5 });
    const bodies = [
      { 'rating.average': 4.9 },
      { $set: { rating: { average: 4.9, count: 2500 } } },
      { $inc: { stock: 100 } },
      { $unset: { price: 1 } },
      { price: 900, specifications: [{ label: 'Metal', value: { $gt: '' } }] },
      { dimensions: { 'length.cm': 3 } },
    ];
    for (const body of bodies) {
      const res = await api(app, staff.token).put(`/api/products/${product._id}`).send(body);
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    const stored = await Product.findById(product._id);
    assert.equal(stored.stock, 5);
    assert.equal(stored.price, 1000);
    assert.equal(stored.rating.count, 0);
  });

  it('refuses them on customer routes too (profile, orders, coupons)', async () => {
    assert.equal((await api(app, customer.token).put('/api/users/profile').send({ $set: { role: 'admin' } })).status, 400);
    assert.equal((await api(app, customer.token).put('/api/users/profile').send({ 'addresses.0.city': 'X' })).status, 400);
    assert.equal((await User.findById(customer.user._id)).role, 'customer');
    const product = await createProduct();
    const order = await api(app, customer.token)
      .post('/api/orders')
      .send({ items: [{ product: product._id.toString(), quantity: 1, 'price.override': 1 }], paymentMethod: 'cod' });
    assert.equal(order.status, 400);
    const coupon = await Coupon.create({ code: 'X10', discountType: 'fixed', discountValue: 10, validUntil: new Date(Date.now() + 86400000) });
    const res = await api(app, admin.token).put(`/api/coupons/${coupon._id}`).send({ $inc: { usedCount: -5 } });
    assert.equal(res.status, 400);
    assert.equal((await Coupon.findById(coupon._id)).usedCount, 0);
  });

  it('refuses them in settings and CMS bodies', async () => {
    assert.equal((await api(app, admin.token).put('/api/settings').send({ $set: { 'tax.gstRate': 0 } })).status, 400);
    assert.equal((await api(app, admin.token).patch('/api/settings/tax').send({ 'gstRate.x': 1 })).status, 400);
    assert.equal((await api(app, staff.token).post('/api/cms/faq').send({ question: 'Q?', answer: 'A', $where: '1' })).status, 400);
    assert.equal(await FAQ.countDocuments(), 0);
  });

  it('leaves ordinary text alone: dots and dollars in values are fine', async () => {
    const product = await createProduct();
    const res = await api(app, staff.token)
      .put(`/api/products/${product._id}`)
      .send({ description: 'Gold-plated. Costs $20 in the US.', tags: ['a.b', '$x'] });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.product.tags, ['a.b', '$x']);
  });
});

describe('edits change only the fields a form may set; other keys are ignored', () => {
  it('product: the admin edit form payload saves; rating, slug, ids and unknown keys are ignored', async () => {
    const category = await createCategory();
    const product = await createProduct({ name: 'Jhumka', category: category._id });
    const res = await api(app, staff.token)
      .put(`/api/products/${product._id}`)
      .send({
        // What the admin edit page sends, including 'purity', which the model does not have
        name: 'Jhumka Pair',
        description: 'Temple jhumkas in silver.',
        price: 2400,
        discount: 5,
        category: category._id.toString(),
        materials: 'Silver',
        purity: '92.5',
        stock: 3,
        sku: product.sku,
        images: [{ url: 'https://example.com/j.jpg' }],
        tags: ['temple'],
        specifications: [{ label: 'Metal', value: 'Silver' }],
        precautions: 'Keep dry',
        isActive: true,
        // Server-owned and unknown keys
        rating: { average: 4.9, count: 2500 },
        reviews: [customer.user._id],
        slug: 'hijacked',
        createdAt: '2014-01-01',
        soldCount: 9999,
      });
    assert.equal(res.status, 200, res.body.message);
    const stored = await Product.findById(product._id).lean();
    assert.equal(stored.name, 'Jhumka Pair');
    assert.equal(stored.price, 2400);
    assert.equal(stored.stock, 3);
    assert.equal(stored.rating.count, 0);
    assert.deepEqual(stored.reviews, []);
    assert.equal(stored.slug, product.slug);
    assert.ok(stored.createdAt > new Date('2020-01-01'));
    assert.equal(stored.soldCount, undefined);
    assert.equal(stored.purity, undefined);
  });

  it('product: the older stockQuantity key still sets stock', async () => {
    const product = await createProduct({ stock: 1 });
    await api(app, staff.token).put(`/api/products/${product._id}`).send({ stockQuantity: 8 });
    assert.equal((await Product.findById(product._id)).stock, 8);
  });

  it('category: the form payload saves; slug and subCategories are ignored', async () => {
    const category = await createCategory({ name: 'Anklets' });
    const res = await api(app, staff.token)
      .put(`/api/categories/${category._id}`)
      .send({ name: 'Payals', description: 'Silver payals', slug: 'hijacked', subCategories: [customer.user._id] });
    assert.equal(res.status, 200);
    const stored = await Category.findById(category._id).lean();
    assert.equal(stored.name, 'Payals');
    assert.equal(stored.slug, category.slug);
    assert.deepEqual(stored.subCategories, []);
  });

  it('FAQ, hero and promotional bar: posting back the loaded document saves, ids, counters and version stay the server\'s', async () => {
    const faq = await FAQ.create({ question: 'Q?', answer: 'A', views: 7 });
    const faqDoc = (await api(app, staff.token).get(`/api/cms/faq/${faq._id}`)).body.data;
    const savedFaq = await api(app, staff.token).put(`/api/cms/faq/${faq._id}`).send({ ...faqDoc, answer: 'New answer', views: 0 });
    assert.equal(savedFaq.status, 200, savedFaq.body.message);
    assert.equal(savedFaq.body.data.answer, 'New answer');
    assert.equal(savedFaq.body.data.views, 7);

    const hero = await HeroSection.create({ title: 'Old' });
    const heroDoc = (await api(app, staff.token).get(`/api/cms/hero/${hero._id}`)).body.data;
    const savedHero = await api(app, staff.token).put(`/api/cms/hero/${hero._id}`).send({ ...heroDoc, title: 'New', version: 99 });
    assert.equal(savedHero.status, 200, savedHero.body.message);
    assert.equal(savedHero.body.data.title, 'New');
    assert.equal(savedHero.body.data.version, 2);

    const bar = await PromotionalBar.create({ messages: [{ text: 'Hi' }] });
    const barDoc = (await api(app, staff.token).get(`/api/cms/promotional-bar/${bar._id}`)).body.data;
    const savedBar = await api(app, staff.token).put(`/api/cms/promotional-bar/${bar._id}`).send({ ...barDoc, createdAt: '2014-01-01' });
    assert.equal(savedBar.status, 200, savedBar.body.message);
    assert.ok(new Date(savedBar.body.data.createdAt) > new Date('2020-01-01'));
  });

  it('static content: a new section and a later edit both save', async () => {
    const first = await api(app, staff.token).put('/api/cms/static/about-mission').send({ title: 'Mission', _id: 'x', version: 50 });
    assert.equal(first.status, 200, first.body.message);
    const second = await api(app, staff.token).put('/api/cms/static/about-mission').send({ title: 'Our mission' });
    assert.equal(second.body.data.title, 'Our mission');
    assert.equal(second.body.data.sectionKey, 'about-mission');
  });

  it('settings: the form posting back the whole loaded document saves; ids and unknown keys are ignored', async () => {
    const loaded = (await api(app, admin.token).get('/api/settings')).body.data;
    const res = await api(app, admin.token)
      .put('/api/settings')
      .send({ ...loaded, siteName: 'Vasukriti Jewels', _id: 'not-an-id', __v: 42, isAdmin: true });
    assert.equal(res.status, 200, res.body.message);
    const stored = await Settings.findOne().lean();
    assert.equal(stored.siteName, 'Vasukriti Jewels');
    assert.equal(String(stored._id), String(loaded._id));
    assert.equal(stored.isAdmin, undefined);
  });
});
