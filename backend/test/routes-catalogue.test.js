/**
 * Products and categories: public reads, admin writes, soft delete and restore, bulk upload.
 * Multi-category filters, inactive views and caching are in http-errors.test.js.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { startTestApp, stopTestApp, resetDb, api, createUser, createProduct, createCategory } = require('./helpers/setup');

const Product = require('../src/models/Product');
const Category = require('../src/models/Category');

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

const productForm = (category, overrides = {}) => ({
  name: 'Kundan Choker',
  description: 'A kundan choker set in gold-plated silver.',
  price: 8500,
  category: category._id.toString(),
  sku: 'KC-001',
  stock: 4,
  materials: 'Silver, kundan',
  images: [{ url: 'https://example.com/choker.jpg' }],
  ...overrides,
});

describe('a bag\'s current prices and stock (GET /products/bag/current)', () => {
  it('answers the current price, discount and stock of active products, never cached', async () => {
    const ring = await createProduct({ name: 'Floral Ring', price: 300, stock: 4 });
    const bangle = await createProduct({ name: 'Pastel Bangle', price: 1200, stock: 2 });
    await Product.updateOne({ _id: bangle._id }, { price: 1300, discount: 10, stock: 1 });

    const res = await api(app).get(`/api/products/bag/current?ids=${ring._id},${bangle._id}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    const byName = Object.fromEntries(res.body.data.products.map((p) => [p.name, p]));
    assert.deepEqual(Object.keys(byName).sort(), ['Floral Ring', 'Pastel Bangle']);
    assert.equal(byName['Pastel Bangle'].price, 1300);
    assert.equal(byName['Pastel Bangle'].discount, 10);
    assert.equal(byName['Pastel Bangle'].stock, 1);
    assert.equal(byName['Floral Ring'].stock, 4);
    assert.ok(byName['Floral Ring'].slug && Array.isArray(byName['Floral Ring'].images));
  });

  it('leaves out retired and unknown products, and ignores ids that are not ids', async () => {
    const active = await createProduct({ name: 'Charm Bracelet' });
    const retired = await createProduct({ name: 'Old Ring', isActive: false });
    const unknown = new mongoose.Types.ObjectId();
    const res = await api(app).get(`/api/products/bag/current?ids=${active._id},${retired._id},${unknown},not-an-id,{"$gt":""}`);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.products.map((p) => p.name), ['Charm Bracelet']);
  });

  it('answers an empty list for no ids', async () => {
    for (const path of ['/api/products/bag/current', '/api/products/bag/current?ids=', '/api/products/bag/current?ids[$ne]=x']) {
      const res = await api(app).get(path);
      assert.equal(res.status, 200, path);
      assert.deepEqual(res.body.data.products, [], path);
    }
  });

  it('shows a price change at once, unlike the cached product page', async () => {
    const piece = await createProduct({ name: 'Drop Earring', price: 650 });
    await api(app).get(`/api/products/bag/current?ids=${piece._id}`);
    await Product.updateOne({ _id: piece._id }, { price: 700 });
    const res = await api(app).get(`/api/products/bag/current?ids=${piece._id}`);
    assert.equal(res.body.data.products[0].price, 700);
  });
});

describe('price filters and sorts use the price after discount', () => {
  it('finds a discounted piece by the price it sells for, not its list price', async () => {
    const category = await createCategory();
    await createProduct({ name: 'Plain Ring', price: 900, category: category._id });
    await createProduct({ name: 'Offer Bangle', price: 1100, discount: 10, category: category._id }); // sells for 990
    await createProduct({ name: 'Dear Choker', price: 1500, category: category._id });

    const under1000 = await api(app).get('/api/products?minPrice=0&maxPrice=1000');
    assert.equal(under1000.status, 200);
    assert.deepEqual(under1000.body.data.products.map((p) => p.name).sort(), ['Offer Bangle', 'Plain Ring']);
    assert.equal(under1000.body.data.pagination.total, 2);

    const from1000 = await api(app).get('/api/products?minPrice=1000');
    assert.deepEqual(from1000.body.data.products.map((p) => p.name), ['Dear Choker']);
  });

  it('sorts by the price after discount, both ways, with the category and pages as before', async () => {
    const category = await createCategory({ name: 'Bangles', slug: 'bangles' });
    await createProduct({ name: 'A 1200 less 50%', price: 1200, discount: 50, category: category._id }); // 600
    await createProduct({ name: 'B 700', price: 700, category: category._id });
    await createProduct({ name: 'C 1000 less 10%', price: 1000, discount: 10, category: category._id }); // 900
    const orphan = await createProduct({ name: 'D 800, category deleted', price: 800 });
    await Category.deleteOne({ _id: orphan.category });

    const cheapest = await api(app).get('/api/products?sort=price');
    assert.equal(cheapest.status, 200);
    assert.deepEqual(cheapest.body.data.products.map((p) => p.name), ['A 1200 less 50%', 'B 700', 'D 800, category deleted', 'C 1000 less 10%']);
    const first = cheapest.body.data.products[0];
    assert.deepEqual(Object.keys(first.category).sort(), ['_id', 'name', 'slug']);
    assert.equal(first.category.slug, 'bangles');
    assert.equal(cheapest.body.data.products[2].category, null);
    // The long fields stay out of a public list, as in every other sort
    assert.equal(first.description, undefined);
    assert.equal(first.salePriceForSort, undefined);

    const dearest = await api(app).get('/api/products?sort=-price&limit=2');
    assert.deepEqual(dearest.body.data.products.map((p) => p.name), ['C 1000 less 10%', 'D 800, category deleted']);
    assert.equal(dearest.body.data.pagination.total, 4);
    const page2 = await api(app).get('/api/products?sort=-price&limit=2&page=2');
    assert.deepEqual(page2.body.data.products.map((p) => p.name), ['B 700', 'A 1200 less 50%']);
  });

  it('combines a category, a price range and the sort', async () => {
    const rings = await createCategory({ name: 'Rings', slug: 'rings' });
    const other = await createCategory({ name: 'Earrings', slug: 'earrings' });
    await createProduct({ name: 'Ring 500', price: 500, category: rings._id });
    await createProduct({ name: 'Ring 2000 less 75%', price: 2000, discount: 75, category: rings._id }); // 500 too
    await createProduct({ name: 'Ring 1500', price: 1500, category: rings._id });
    await createProduct({ name: 'Earring 400', price: 400, category: other._id });
    const res = await api(app).get('/api/products?category=rings&maxPrice=1000&sort=-price');
    assert.deepEqual(res.body.data.products.map((p) => p.name).sort(), ['Ring 2000 less 75%', 'Ring 500']);
  });
});

describe('public product reads', () => {
  it('lists, finds by slug, and serves featured, new arrivals and best sellers', async () => {
    const product = await createProduct({ name: 'Temple Earrings', isFeatured: true, isNewArrival: true });
    await createProduct({ name: 'Hidden Ring', isActive: false, isFeatured: true });

    const list = await api(app).get('/api/products');
    assert.equal(list.status, 200);
    assert.equal(list.body.data.products.length, 1);

    const one = await api(app).get(`/api/products/${product.slug}`);
    assert.equal(one.status, 200);
    assert.equal(one.body.data.product.name, 'Temple Earrings');

    for (const path of ['featured', 'new-arrivals', 'best-sellers']) {
      const res = await api(app).get(`/api/products/${path}`);
      assert.equal(res.status, 200, path);
      const names = JSON.stringify(res.body.data);
      assert.ok(!names.includes('Hidden Ring'), `${path} shows an inactive product`);
    }
    assert.equal((await api(app).get('/api/products/no-such-piece')).status, 404);
  });

  it('searches active products, with autocomplete suggestions', async () => {
    await createProduct({ name: 'Polki Bangle' });
    await createProduct({ name: 'Polki Studs', isActive: false });
    const full = await api(app).get('/api/products/search/autocomplete?q=polki');
    assert.equal(full.status, 200);
    assert.equal(full.body.data.count, 1);
    const auto = await api(app).get('/api/products/search/autocomplete?q=pol&autocomplete=true');
    assert.deepEqual(auto.body.data.suggestions, ['Polki Bangle']);
    const short = await api(app).get('/api/products/search/autocomplete?q=p');
    assert.deepEqual(short.body.data.products, []);
  });
});

describe('admin product writes', () => {
  it('staff create, update, restock and delete a product', async () => {
    const category = await createCategory();
    const created = await api(app, staff.token).post('/api/products').send(productForm(category));
    assert.equal(created.status, 201, created.body.message);
    const id = created.body.data.product._id;
    assert.ok(created.body.data.product.slug);

    const updated = await api(app, staff.token).put(`/api/products/${id}`).send({ price: 9000, name: 'Kundan Choker Set' });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.data.product.price, 9000);

    const restocked = await api(app, staff.token).patch(`/api/products/${id}/stock`).send({ stockQuantity: 9 });
    assert.equal(restocked.status, 200);
    assert.equal((await Product.findById(id)).stock, 9);

    assert.equal((await api(app, staff.token).delete(`/api/products/${id}`)).status, 200);
    const stored = await Product.findById(id);
    assert.equal(stored.isActive, false);
    assert.match(stored.sku, /_DELETED_/);
    assert.equal((await api(app).get(`/api/products/${stored.slug}`)).status, 404);
  });

  it('refuses missing or invalid fields with 400 and creates nothing', async () => {
    const category = await createCategory();
    const bad = [
      { name: '' },
      { description: 'short' },
      { price: -1 },
      { price: 'free' },
      { category: 'nope' },
      { sku: '' },
      { stock: -3 },
      { stock: 1.5 },
      { images: 'one.jpg' },
      { materials: ['gold'] },
    ];
    for (const overrides of bad) {
      const res = await api(app, admin.token).post('/api/products').send(productForm(category, overrides));
      assert.equal(res.status, 400, JSON.stringify(overrides));
    }
    assert.equal(await Product.countDocuments(), 0);
  });

  it('refuses a duplicate SKU with a 4xx', async () => {
    const category = await createCategory();
    await api(app, admin.token).post('/api/products').send(productForm(category));
    const dup = await api(app, admin.token).post('/api/products').send(productForm(category, { name: 'Another choker' }));
    assert.ok([400, 409].includes(dup.status), String(dup.status));
  });

  it('refuses invalid updates, a malformed id and a missing product', async () => {
    const product = await createProduct();
    assert.equal((await api(app, admin.token).put(`/api/products/${product._id}`).send({ price: -5 })).status, 400);
    assert.equal((await api(app, admin.token).patch(`/api/products/${product._id}/stock`).send({ stockQuantity: -1 })).status, 400);
    assert.equal((await api(app, admin.token).put('/api/products/nope').send({ price: 5 })).status, 400);
    assert.equal((await api(app, admin.token).delete(`/api/products/${new mongoose.Types.ObjectId()}`)).status, 404);
    assert.equal((await Product.findById(product._id)).price, 1000);
  });

  it('never lets an edit set the review rating or count', async () => {
    const product = await createProduct();
    await api(app, staff.token)
      .put(`/api/products/${product._id}`)
      .send({ price: 1100, rating: { average: 4.9, count: 2500 } });
    const stored = await Product.findById(product._id);
    assert.equal(stored.price, 1100);
    assert.equal(stored.rating.count, 0);
    assert.equal(stored.rating.average, 0);
  });

  it('re-activating a deleted product gives it back its own SKU', async () => {
    const product = await createProduct({ sku: 'RING-7' });
    await api(app, staff.token).delete(`/api/products/${product._id}`);
    const res = await api(app, staff.token).put(`/api/products/${product._id}`).send({ isActive: true });
    assert.equal(res.status, 200);
    const stored = await Product.findById(product._id);
    assert.equal(stored.isActive, true);
    assert.equal(stored.sku, 'RING-7');
  });

  it('refuses to re-activate when another product now uses the SKU, and keeps it deleted', async () => {
    const product = await createProduct({ sku: 'RING-8' });
    await api(app, staff.token).delete(`/api/products/${product._id}`);
    await createProduct({ sku: 'RING-8' });
    const res = await api(app, staff.token).put(`/api/products/${product._id}`).send({ isActive: true });
    assert.equal(res.status, 409);
    assert.equal((await Product.findById(product._id)).isActive, false);
  });

  it('cleanup-deleted renames the SKUs of inactive products that still hold their original SKU', async () => {
    const product = await createProduct({ sku: 'OLD-1', isActive: false });
    const res = await api(app, staff.token).post('/api/products/cleanup-deleted');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.updated, 1);
    assert.match((await Product.findById(product._id)).sku, /^OLD-1_DELETED_/);
  });
});

describe('bulk upload', () => {
  it('creates the template\'s rows, including several materials, and reports bad rows', async () => {
    await createCategory({ name: 'Rings' });
    await createCategory({ name: 'Necklaces' });
    const rows = [
      { name: 'Gold Ring', description: 'Beautiful 22K gold ring', price: '45000', stock: '10', category: 'Rings', sku: 'GR001', materials: 'Gold', tags: 'wedding|bridal', specifications: 'Purity:22K|Weight:15g' },
      { name: 'Diamond Necklace', description: 'Stunning diamond necklace', price: '125000', stock: '5', category: 'Necklaces', sku: 'DN001', materials: 'Diamond|Platinum' },
      { name: 'No Price', category: 'Rings', sku: 'NP1' },
      { name: 'Lost', price: '10', category: 'Anklets', sku: 'L1' },
    ];
    const res = await api(app, staff.token).post('/api/products/bulk-upload').send({ products: rows });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.success.map((r) => r.sku), ['GR001', 'DN001'], JSON.stringify(res.body.data.errors));
    assert.deepEqual(res.body.data.errors.map((r) => r.row), [4, 5]);
    assert.equal((await Product.findOne({ sku: 'DN001' })).materials, 'Diamond, Platinum');
  });

  it('refuses a body without a list of products', async () => {
    assert.equal((await api(app, staff.token).post('/api/products/bulk-upload').send({ products: [] })).status, 400);
    assert.equal((await api(app, staff.token).post('/api/products/bulk-upload').send({})).status, 400);
  });
});

describe('categories', () => {
  it('lists, builds the tree, finds by slug; staff create, update and delete', async () => {
    const created = await api(app, staff.token).post('/api/categories').send({ name: 'Bangles', description: 'Bangles and kadas' });
    assert.equal(created.status, 201);
    const parent = created.body.data.category;
    const child = (await api(app, staff.token).post('/api/categories').send({ name: 'Gold Bangles', parentCategory: parent._id })).body.data.category;

    assert.equal((await api(app).get('/api/categories')).body.data.categories.length, 2);
    const tree = await api(app).get('/api/categories/tree');
    assert.equal(tree.status, 200);
    assert.equal((await api(app).get(`/api/categories/${parent.slug}`)).status, 200);

    const updated = await api(app, staff.token).put(`/api/categories/${child._id}`).send({ description: 'Pure gold' });
    assert.equal(updated.body.data.category.description, 'Pure gold');

    assert.equal((await api(app, staff.token).delete(`/api/categories/${parent._id}`)).status, 400, 'has a subcategory');
    assert.equal((await api(app, staff.token).delete(`/api/categories/${child._id}`)).status, 200);
    assert.equal((await Category.findById(child._id)).isActive, false);
    assert.equal((await api(app).get(`/api/categories/${child.slug}`)).status, 404);
  });

  it('refuses a duplicate or short name, a bad parent, being its own parent, and a category with products', async () => {
    const category = await createCategory({ name: 'Rings' });
    assert.equal((await api(app, admin.token).post('/api/categories').send({ name: 'Rings' })).status, 400);
    assert.equal((await api(app, admin.token).post('/api/categories').send({ name: 'R' })).status, 400);
    assert.equal((await api(app, admin.token).post('/api/categories').send({ name: 'Toe rings', parentCategory: 'nope' })).status, 400);
    assert.equal((await api(app, admin.token).put(`/api/categories/${category._id}`).send({ parentCategory: category._id.toString() })).status, 400);
    await createProduct({ category: category._id });
    assert.equal((await api(app, admin.token).delete(`/api/categories/${category._id}`)).status, 400);
    assert.equal((await Category.findById(category._id)).isActive, true);
  });

  it('?stocked=true lists only active categories with at least one active product', async () => {
    const stocked = await createCategory({ name: 'Earrings' });
    await createCategory({ name: 'Anklets' });
    const retiredOnly = await createCategory({ name: 'Nose pins' });
    const inactive = await createCategory({ name: 'Brooches', isActive: false });
    await createProduct({ category: stocked._id });
    await createProduct({ category: retiredOnly._id, isActive: false });
    await createProduct({ category: inactive._id });

    const names = async (query) => (await api(app).get(`/api/categories${query}`)).body.data.categories.map((c) => c.name).sort();
    assert.deepEqual(await names('?stocked=true'), ['Earrings']);
    // Without the flag (the admin panel) every active category is still listed
    assert.deepEqual(await names(''), ['Anklets', 'Earrings', 'Nose pins']);

    // A product whose category id is still stored as a string (before migrate-string-ids) counts
    const legacy = await createCategory({ name: 'Bangles' });
    const product = await createProduct();
    await Product.collection.updateOne({ _id: product._id }, { $set: { category: legacy._id.toString() } });
    require('../src/middleware/cache.middleware').cacheService.clear();
    assert.ok((await names('?stocked=true')).includes('Bangles'));
  });

  it('customers cannot write categories or products', async () => {
    const category = await createCategory();
    assert.equal((await api(app, customer.token).post('/api/categories').send({ name: 'Anklets' })).status, 403);
    assert.equal((await api(app, customer.token).post('/api/products').send(productForm(category))).status, 403);
    assert.equal(await Product.countDocuments(), 0);
  });
});
