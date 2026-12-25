const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { startTestApp, stopTestApp, resetDb, api, createUser, createProduct } = require('./helpers/setup');

const Review = require('../src/models/Review');
const Product = require('../src/models/Product');
const Order = require('../src/models/Order');

let app;
let staff;
let alice;
let bob;

before(async () => {
  app = await startTestApp();
  await resetDb();
  staff = await createUser({ role: 'staff' });
  alice = await createUser();
  bob = await createUser();
});
after(stopTestApp);
beforeEach(() => resetDb({ keep: ['users'] }));

const review = (product, overrides = {}) => ({
  product: product._id.toString(),
  rating: 5,
  title: 'Lovely',
  comment: 'Beautiful finish, exactly as pictured.',
  ...overrides,
});

describe('customer reviews', () => {
  it('a review waits for moderation; once approved it is public and sets the product rating', async () => {
    const product = await createProduct();
    const created = await api(app, alice.token).post('/api/reviews').send(review(product, { rating: 4 }));
    assert.equal(created.status, 201);
    assert.equal(created.body.data.status, 'pending');
    assert.equal(created.body.data.isVerifiedPurchase, false);

    const before = await api(app).get(`/api/reviews/product/${product._id}`);
    assert.equal(before.body.data.reviews.length, 0);

    const approved = await api(app, staff.token).patch(`/api/reviews/${created.body.data._id}/status`).send({ status: 'approved' });
    assert.equal(approved.status, 200);
    const after = await api(app).get(`/api/reviews/product/${product._id}`);
    assert.equal(after.body.data.reviews.length, 1);
    assert.equal(after.body.data.reviews[0].user.email, undefined, 'the public list shows no email');
    const stored = await Product.findById(product._id);
    assert.equal(stored.rating.average, 4);
    assert.equal(stored.rating.count, 1);
  });

  it('the product list carries a score and star counts for every approved review, not only the page', async () => {
    const product = await createProduct();
    const reviewers = await Promise.all(Array.from({ length: 12 }, () => createUser()));
    const ratings = [5, 5, 5, 5, 5, 5, 4, 4, 4, 3, 2, 1];
    await Review.insertMany(
      ratings.map((rating, i) => ({ product: product._id, user: reviewers[i].user._id, rating, comment: 'Fine piece, as described.', status: 'approved' }))
    );
    // Pending and rejected reviews are not counted
    await Review.create({ product: product._id, user: alice.user._id, rating: 1, comment: 'Not yet moderated.', status: 'pending' });
    await Review.create({ product: product._id, user: bob.user._id, rating: 1, comment: 'Turned down by staff.', status: 'rejected' });

    const res = await api(app).get(`/api/reviews/product/${product._id}?limit=10`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.reviews.length, 10);
    assert.deepEqual(res.body.data.summary, { average: 4, count: 12, distribution: { 5: 6, 4: 3, 3: 1, 2: 1, 1: 1 } });

    const empty = await api(app).get(`/api/reviews/product/${(await createProduct())._id}`);
    assert.deepEqual(empty.body.data.summary, { average: 0, count: 0, distribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } });
  });

  it('marks a review a verified purchase when the reviewer has a delivered order for it', async () => {
    const product = await createProduct();
    await Order.create({
      user: alice.user._id,
      orderNumber: 'VJ-TEST-1',
      items: [{ product: product._id, name: product.name, price: 1000, quantity: 1, subtotal: 1000 }],
      shippingAddress: { fullName: 'A', phone: '9999999999', addressLine1: 'x', city: 'c', state: 's', pincode: '110001' },
      paymentMethod: 'cod',
      subtotal: 1000,
      totalAmount: 1000,
      orderStatus: 'delivered',
    });
    const created = await api(app, alice.token).post('/api/reviews').send(review(product));
    assert.equal(created.body.data.isVerifiedPurchase, true);
    // Someone else's delivered order does not count
    const other = await api(app, bob.token).post('/api/reviews').send(review(product));
    assert.equal(other.body.data.isVerifiedPurchase, false);
  });

  it('allows one review per customer per product', async () => {
    const product = await createProduct();
    assert.equal((await api(app, alice.token).post('/api/reviews').send(review(product))).status, 201);
    const again = await api(app, alice.token).post('/api/reviews').send(review(product));
    assert.equal(again.status, 400);
    assert.equal(await Review.countDocuments(), 1);
  });

  it('refuses a bad rating, a missing comment, a malformed product and an unknown product', async () => {
    const product = await createProduct();
    for (const overrides of [{ rating: 0 }, { rating: 6 }, { rating: 'great' }, { comment: '' }, { product: 'nope' }, { title: 'x'.repeat(101) }]) {
      const res = await api(app, alice.token).post('/api/reviews').send(review(product, overrides));
      assert.equal(res.status, 400, JSON.stringify(overrides));
    }
    const missing = await api(app, alice.token).post('/api/reviews').send(review({ _id: new mongoose.Types.ObjectId() }));
    assert.equal(missing.status, 404);
    assert.equal(await Review.countDocuments(), 0);
  });

  it('needs a login to review', async () => {
    const product = await createProduct();
    assert.equal((await api(app).post('/api/reviews').send(review(product))).status, 401);
  });
});

describe('helpful votes', () => {
  it('toggles the caller\'s own vote on an approved review', async () => {
    const product = await createProduct();
    const r = await Review.create({ ...review(product), user: alice.user._id, status: 'approved' });
    const first = await api(app, bob.token).post(`/api/reviews/${r._id}/helpful`);
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.data, { helpful: 1, markedByUser: true });
    const second = await api(app, bob.token).post(`/api/reviews/${r._id}/helpful`);
    assert.deepEqual(second.body.data, { helpful: 0, markedByUser: false });
  });

  it('treats a pending or rejected review as not found', async () => {
    const product = await createProduct();
    const pending = await Review.create({ ...review(product), user: alice.user._id });
    const rejected = await Review.create({ ...review(product), user: bob.user._id, status: 'rejected' });
    for (const r of [pending, rejected]) {
      const res = await api(app, bob.token).post(`/api/reviews/${r._id}/helpful`);
      assert.equal(res.status, 404);
      assert.equal((await Review.findById(r._id)).helpful, 0);
    }
  });
});

describe('review moderation', () => {
  it('lists, filters, reads, responds to, rejects and deletes reviews; stats follow', async () => {
    const product = await createProduct();
    const r = await Review.create({ ...review(product), user: alice.user._id, status: 'approved' });
    await Review.create({ ...review(product, { rating: 2, comment: 'Clasp broke after a week.' }), user: bob.user._id });
    await Review.calcAverageRating(product._id);

    const list = await api(app, staff.token).get('/api/reviews?status=pending');
    assert.equal(list.status, 200);
    assert.equal(list.body.data.reviews.length, 1);
    assert.equal((await api(app, staff.token).get('/api/reviews?search=clasp&rating=2')).body.data.reviews.length, 1);
    assert.equal((await api(app, staff.token).get(`/api/reviews?product=${product._id}`)).body.data.pagination.total, 2);

    const one = await api(app, staff.token).get(`/api/reviews/${r._id}`);
    assert.equal(one.body.data.user.email, alice.user.email);

    const responded = await api(app, staff.token).patch(`/api/reviews/${r._id}/respond`).send({ message: 'Thank you!' });
    assert.equal(responded.status, 200);
    assert.equal(responded.body.data.adminResponse.respondedBy.fullName, staff.user.fullName);

    const stats = await api(app, staff.token).get('/api/reviews/stats');
    assert.deepEqual([stats.body.data.total, stats.body.data.pending, stats.body.data.approved], [2, 1, 1]);

    await api(app, staff.token).patch(`/api/reviews/${r._id}/status`).send({ status: 'rejected', rejectionReason: 'Spam' });
    assert.equal((await Product.findById(product._id)).rating.count, 0, 'an un-approved review leaves the rating');

    assert.equal((await api(app, staff.token).delete(`/api/reviews/${r._id}`)).status, 200);
    assert.equal(await Review.countDocuments(), 1);
  });

  it('refuses an unknown status, an empty response, a malformed id and a missing review', async () => {
    const product = await createProduct();
    const r = await Review.create({ ...review(product), user: alice.user._id });
    assert.equal((await api(app, staff.token).patch(`/api/reviews/${r._id}/status`).send({ status: 'hidden' })).status, 400);
    assert.equal((await api(app, staff.token).patch(`/api/reviews/${r._id}/respond`).send({})).status, 400);
    assert.equal((await api(app, staff.token).get('/api/reviews/nope')).status, 400);
    assert.equal((await api(app, staff.token).delete(`/api/reviews/${new mongoose.Types.ObjectId()}`)).status, 404);
    assert.equal((await api(app, staff.token).get('/api/reviews/product/nope')).status, 400);
  });

  it('customers cannot moderate, including their own review', async () => {
    const product = await createProduct();
    const r = await Review.create({ ...review(product), user: alice.user._id });
    assert.equal((await api(app, alice.token).patch(`/api/reviews/${r._id}/status`).send({ status: 'approved' })).status, 403);
    assert.equal((await api(app, alice.token).delete(`/api/reviews/${r._id}`)).status, 403);
    assert.equal((await api(app, bob.token).get(`/api/reviews/${r._id}`)).status, 403);
    assert.equal((await Review.findById(r._id)).status, 'pending');
  });
});
