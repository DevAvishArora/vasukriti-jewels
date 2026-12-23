const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const mongoose = require('mongoose');
// Loading the helper sets the dummy test configuration; the app itself is booted below on a replica set
const { resetDb, api, createUser, orderBody } = require('./helpers/setup');
const { MongoMemoryReplSet, MongoMemoryServer } = require('mongodb-memory-server');
const { migrate, restore, convertDocument, schemaTargets, isIsoDateString, describeWriteError } = require('../scripts/migrate-string-ids');

const { EJSON } = mongoose.mongo.BSON;
const SCRIPT = path.join(__dirname, '..', 'scripts', 'migrate-string-ids.js');
const DAY = 24 * 60 * 60 * 1000;

let app;
let backupDir;
let replSet;

// A one-node replica set, like every Atlas cluster, so _id changes take the transaction path
before(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(replSet.getUri(), { dbName: 'vasukriti-test' });
  const transporter = require('../src/config/email');
  transporter.sendMail = async () => ({ messageId: 'stubbed' });
  app = require('../src/app');
  const modelsDir = path.join(__dirname, '..', 'src', 'models');
  fs.readdirSync(modelsDir).forEach((f) => require(path.join(modelsDir, f)));
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
});
after(async () => {
  await mongoose.disconnect();
  await replSet.stop();
});
beforeEach(async () => {
  await resetDb();
  backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'string-ids-'));
});

const ids = {
  category: '6964acb05f8d291f40392a65',
  product: '696e50d32e8c5568da0e45ca',
  image: '696e50d32e8c5568da0e45cb',
  coupon: '6964a9005f8d291f40392a23',
  order: '6963fb25390836809e4ae399',
};
const iso = (offset) => new Date(Date.now() + offset).toISOString();

/** Inserts documents the way scripts/import-data.js does: JSON with every id and date as a string. */
const importAsJson = async (collection, docs) => {
  const asJson = JSON.parse(JSON.stringify(docs));
  await mongoose.connection.collection(collection).insertMany(asJson);
};

/** A small imported shop: a category, a product in it, a live coupon and a delivered COD order. */
const seedImportedShop = async ({ buyerId }) => {
  await importAsJson('categories', [
    { _id: ids.category, name: 'Bangle Bracelets', slug: 'bangle-bracelets', parentCategory: null, subCategories: [], isActive: true, createdAt: iso(-10 * DAY), updatedAt: iso(-10 * DAY) },
  ]);
  await importAsJson('products', [
    {
      _id: ids.product,
      name: 'Enamel Bangle',
      description: 'Imported product',
      category: ids.category,
      price: 1000,
      sku: 'BB026',
      slug: 'enamel-bangle',
      stock: 5,
      images: [{ _id: ids.image, url: 'https://example.com/b.jpg', isPrimary: true }],
      reviews: [],
      isActive: true,
      createdAt: iso(-9 * DAY),
      updatedAt: iso(-9 * DAY),
    },
  ]);
  await importAsJson('coupons', [
    {
      _id: ids.coupon,
      code: 'IMPORTED10',
      discountType: 'percentage',
      discountValue: 10,
      usedCount: 0,
      usageLimit: 5,
      validFrom: iso(-DAY),
      validUntil: iso(30 * DAY),
      applicableCategories: [ids.category],
      isActive: true,
      createdAt: iso(-DAY),
      updatedAt: iso(-DAY),
    },
  ]);
  await importAsJson('orders', [
    {
      _id: ids.order,
      orderNumber: 'ORD-IMPORTED-1',
      user: buyerId,
      items: [{ product: ids.product, name: 'Enamel Bangle', price: 1000, quantity: 1, subtotal: 1000 }],
      shippingAddress: { fullName: 'Test Buyer', phone: '9999999999', addressLine1: '1 Test Street', city: 'Testville', state: 'TS', pincode: '110001' },
      paymentMethod: 'cod',
      paymentStatus: 'pending',
      orderStatus: 'delivered',
      statusHistory: [{ status: 'delivered', timestamp: iso(-2 * DAY) }],
      subtotal: 1000,
      totalAmount: 1000,
      deliveredAt: iso(-2 * DAY),
      createdAt: iso(-3 * DAY),
      updatedAt: iso(-2 * DAY),
    },
  ]);
};

const quiet = () => {};
const raw = (collection, filter = {}) => mongoose.connection.collection(collection).find(filter).toArray();
const dump = async () => {
  const out = {};
  for (const name of ['categories', 'products', 'coupons', 'orders']) {
    out[name] = EJSON.stringify(await mongoose.connection.collection(name).find({}).sort({ _id: 1 }).toArray(), { relaxed: false });
  }
  return out;
};
const byName = (outcome, name) => outcome.report.collections.find((c) => c.name === name);
/** Simulates a crash after each write but before its 'done' line: drops every 'done' entry. */
const dropDoneEntries = (journalFile) => {
  const kept = fs.readFileSync(journalFile, 'utf8').split('\n').filter((line) => line && !line.includes('"state":"done"'));
  fs.writeFileSync(journalFile, kept.join('\n') + '\n');
};
/** The journal's entries, in order. */
const journalOf = (outcome) =>
  fs.readFileSync(outcome.journalFile, 'utf8').split('\n').filter(Boolean).map((line) => EJSON.parse(line, { relaxed: false }));

describe('migrate-string-ids: what it converts', () => {
  it('reads ObjectId and Date paths from the schema, inside sub-documents and arrays', () => {
    const labels = (model) => schemaTargets(mongoose.model(model).schema).map((t) => `${t.kind}:${t.segments.join('.')}`);
    const order = labels('Order');
    assert.ok(order.includes('date:statusHistory.$.timestamp'));
    assert.ok(order.includes('id:items.$.product'));
    assert.ok(order.includes('id:user'));
    assert.ok(order.includes('date:createdAt'));
    assert.ok(labels('Coupon').includes('id:applicableCategories.$'));
    assert.ok(labels('Product').includes('id:images.$._id'));
    assert.ok(!order.includes('id:_id'), 'the root _id is handled by re-insert, not as a path');
  });

  it('accepts only exact toISOString() strings as dates', () => {
    assert.equal(isIsoDateString('2026-01-12T08:11:28.539Z'), true);
    assert.equal(isIsoDateString('2026-01-12'), false);
    assert.equal(isIsoDateString('2026-01-12T08:11:28Z'), false);
    assert.equal(isIsoDateString('2026-01-12T08:11:28.539+05:30'), false);
    assert.equal(isIsoDateString('2026-02-30T00:00:00.000Z'), false, 'an impossible date does not round-trip');
    assert.equal(isIsoDateString(new Date()), false);
  });

  it('reports upper-case hex ids and leaves them, and leaves non-ISO dates alone', () => {
    const targets = schemaTargets(mongoose.model('Coupon').schema);
    const upper = ids.category.toUpperCase();
    const result = convertDocument(
      { _id: ids.coupon.toUpperCase(), applicableCategories: [upper, ids.category], validFrom: '2026-01-12', validUntil: '2026-03-01T00:00:00.000Z' },
      targets
    );
    assert.deepEqual(result.upperHex.sort(), ['_id', 'applicableCategories[0]']);
    assert.equal(result.doc._id, ids.coupon.toUpperCase());
    assert.equal(result.doc.applicableCategories[0], upper);
    assert.ok(result.doc.applicableCategories[1] instanceof mongoose.Types.ObjectId);
    assert.equal(result.doc.validFrom, '2026-01-12');
    assert.ok(result.doc.validUntil instanceof Date);
    assert.equal(result.rootId, false);
  });
});

describe('migrate-string-ids against a database', () => {
  it('dry run counts per collection and changes nothing', async () => {
    const { user } = await createUser();
    await seedImportedShop({ buyerId: String(user._id) });
    const before = await dump();

    const outcome = await migrate(mongoose.connection, { backupDir, log: quiet });

    assert.equal(outcome.planned, 4);
    assert.equal(outcome.backupFile, null);
    assert.deepEqual(await dump(), before);
    assert.deepEqual(fs.readdirSync(backupDir), []);
    const products = byName(outcome, 'products');
    assert.equal(products.rootIds, 1);
    assert.equal(products.ids, 2, 'category and images[0]._id');
    assert.equal(products.dates, 2);
    const orders = byName(outcome, 'orders');
    assert.equal(orders.rootIds, 1);
    assert.equal(orders.ids, 2, 'user and items[0].product');
    assert.equal(orders.dates, 4, 'statusHistory[0].timestamp, deliveredAt, createdAt, updatedAt');
    assert.equal(byName(outcome, 'coupons').dates, 4);
  });

  it('fixes category pages, coupons, checkout and date-range analytics', async () => {
    const buyer = await createUser();
    const admin = await createUser({ role: 'admin' });
    await seedImportedShop({ buyerId: String(buyer.user._id) });
    const checkout = () =>
      api(app, buyer.token).post('/api/orders').send(orderBody([{ product: ids.product, quantity: 1 }], { couponCode: 'imported10' }));

    // The bugs the import left behind
    assert.equal((await api(app).get(`/api/products?category=${ids.category}`)).body.data.products.length, 0);
    assert.equal((await api(app, admin.token).get('/api/coupons?status=active')).body.data.coupons.length, 0);
    assert.equal((await api(app, admin.token).get('/api/analytics/dashboard?period=30')).body.data.orders.total, 0);
    assert.notEqual((await checkout()).status, 201);

    const outcome = await migrate(mongoose.connection, { apply: true, backupDir, log: quiet });
    assert.equal(outcome.changed, 4);
    assert.equal(outcome.remaining, 0);
    assert.deepEqual(outcome.failed, []);
    // The script writes to MongoDB directly, so the app's response cache (up to 5 minutes) still holds the old answers
    require('../src/middleware/cache.middleware').cacheService.clear();

    const products = (await api(app).get(`/api/products?category=${ids.category}`)).body.data.products;
    assert.deepEqual(products.map((p) => p.sku), ['BB026']);
    const active = (await api(app, admin.token).get('/api/coupons?status=active')).body.data.coupons;
    assert.deepEqual(active.map((c) => c.code), ['IMPORTED10']);
    const validated = await api(app, buyer.token).post('/api/coupons/validate').send({ code: 'imported10', orderAmount: 1000 });
    assert.equal(validated.status, 200);
    assert.equal(validated.body.data.couponId, ids.coupon);
    const dashboard = (await api(app, admin.token).get('/api/analytics/dashboard?period=30')).body.data;
    assert.equal(dashboard.orders.total, 1);
    assert.equal(dashboard.revenue.total, 1000);
    assert.deepEqual(dashboard.topProducts.map((p) => p.name), ['Enamel Bangle']);

    const placed = await checkout();
    assert.equal(placed.status, 201);
    const [coupon] = await raw('coupons');
    assert.equal(coupon.usedCount, 1);
    assert.ok(coupon._id instanceof mongoose.Types.ObjectId);
    assert.ok(coupon.validUntil instanceof Date);
    const [imported] = await raw('orders', { orderNumber: 'ORD-IMPORTED-1' });
    assert.ok(imported.statusHistory[0].timestamp instanceof Date);
    assert.ok(imported.items[0].product instanceof mongoose.Types.ObjectId);
    assert.equal(imported.shippingAddress.city, 'Testville', 'fields the migration does not own are kept');
  });

  it('backs up first, and --restore puts every document back exactly', async () => {
    const { user } = await createUser();
    await seedImportedShop({ buyerId: String(user._id) });
    const before = await dump();

    const outcome = await migrate(mongoose.connection, { apply: true, backupDir, log: quiet });
    assert.ok(fs.existsSync(outcome.backupFile));
    assert.equal(fs.statSync(outcome.backupFile).mode & 0o777, 0o600);
    assert.notDeepEqual(await dump(), before);

    const migrated = await dump();
    const dry = await restore(mongoose.connection, outcome.backupFile, { log: quiet });
    assert.equal(dry.restored, 4, 'the dry run counts what it would restore');
    assert.deepEqual(await dump(), migrated, 'and changes nothing');
    const restored = await restore(mongoose.connection, outcome.backupFile, { apply: true, log: quiet });
    assert.equal(restored.restored, 4);
    assert.deepEqual(await dump(), before);
  });

  it('is a no-op on a second run', async () => {
    const { user } = await createUser();
    await seedImportedShop({ buyerId: String(user._id) });
    await migrate(mongoose.connection, { apply: true, backupDir, log: quiet });

    const again = await migrate(mongoose.connection, { apply: true, backupDir, log: quiet });
    assert.equal(again.planned, 0);
    assert.equal(again.backupFile, null);
  });

  it('with dates off converts ids only', async () => {
    const { user } = await createUser();
    await seedImportedShop({ buyerId: String(user._id) });

    await migrate(mongoose.connection, { apply: true, dates: false, backupDir, log: quiet });

    const [coupon] = await raw('coupons');
    assert.ok(coupon._id instanceof mongoose.Types.ObjectId);
    assert.equal(typeof coupon.validUntil, 'string');
    const [order] = await raw('orders');
    assert.equal(typeof order.statusHistory[0].timestamp, 'string');
  });

  it('leaves a string _id whose ObjectId already exists, and reports it', async () => {
    const Category = mongoose.model('Category');
    await Category.collection.insertOne({ _id: new mongoose.Types.ObjectId(ids.category), name: 'Real', slug: 'real' });
    await importAsJson('categories', [{ _id: ids.category, name: 'Copy', slug: 'copy' }]);

    const outcome = await migrate(mongoose.connection, { apply: true, backupDir, log: quiet });

    assert.deepEqual(byName(outcome, 'categories').conflicts, [ids.category]);
    assert.equal(outcome.planned, 0);
    assert.equal((await raw('categories')).length, 2);
  });

  it('skips a document the app changed after the scan', async () => {
    await importAsJson('categories', [{ _id: ids.category, name: 'Rings', slug: 'rings', updatedAt: iso(-DAY) }]);
    // The app saves the category after the backup is written, before the script writes
    const log = async (line) => {
      if (line.includes('Backup written')) {
        await mongoose.connection.collection('categories').updateOne({ _id: ids.category }, { $set: { updatedAt: iso(0) } });
      }
    };

    const outcome = await migrate(mongoose.connection, { apply: true, backupDir, log });

    assert.deepEqual(outcome.skipped, [`categories ${ids.category}`]);
    assert.equal(outcome.changed, 0);
    assert.equal(outcome.remaining, 1);
    assert.equal((await raw('categories'))[0]._id, ids.category);
  });
});

describe('migrate-string-ids: concurrent edits', () => {
  /** A category whose _id is already an ObjectId, with a string ref and no updatedAt. */
  const seedNoUpdatedAt = async () => {
    const _id = new mongoose.Types.ObjectId();
    await mongoose.connection.collection('categories').insertOne({ _id, name: 'Rings', slug: 'rings', parentCategory: ids.category });
    return _id;
  };
  const afterBackup = (edit) => async (line) => {
    if (line.includes('Backup written')) await edit();
  };

  it('skips, not overwrites, a document without updatedAt whose converted field changed meanwhile', async () => {
    const _id = await seedNoUpdatedAt();
    const other = new mongoose.Types.ObjectId();
    const log = afterBackup(() => mongoose.connection.collection('categories').updateOne({ _id }, { $set: { parentCategory: other } }));

    const outcome = await migrate(mongoose.connection, { apply: true, backupDir, log });

    assert.deepEqual(outcome.skipped, [`categories ${_id}`]);
    assert.equal(outcome.changed, 0);
    const [category] = await raw('categories');
    assert.ok(category.parentCategory.equals(other), 'the concurrent edit is kept');
  });

  it('keeps a concurrent edit to a field it does not convert, and still converts', async () => {
    const _id = await seedNoUpdatedAt();
    const log = afterBackup(() => mongoose.connection.collection('categories').updateOne({ _id }, { $set: { name: 'Gold Rings' } }));

    const outcome = await migrate(mongoose.connection, { apply: true, backupDir, log });

    assert.equal(outcome.changed, 1);
    const [category] = await raw('categories');
    assert.equal(category.name, 'Gold Rings');
    assert.ok(category.parentCategory instanceof mongoose.Types.ObjectId);
  });

  it('puts back unchanged a string-_id document edited between scan and re-insert', async () => {
    await importAsJson('categories', [{ _id: ids.category, name: 'Rings', slug: 'rings' }]);
    const log = afterBackup(() => mongoose.connection.collection('categories').updateOne({ _id: ids.category }, { $set: { name: 'Edited' } }));

    const outcome = await migrate(mongoose.connection, { apply: true, backupDir, log });

    assert.deepEqual(outcome.skipped, [`categories ${ids.category}`]);
    const all = await raw('categories');
    assert.equal(all.length, 1);
    assert.equal(all[0]._id, ids.category);
    assert.equal(all[0].name, 'Edited');
  });
});

describe('migrate-string-ids: restore after the app moved on', () => {
  const migrateShop = async () => {
    const { user } = await createUser();
    await seedImportedShop({ buyerId: String(user._id) });
    return migrate(mongoose.connection, { apply: true, backupDir, log: quiet });
  };
  const productId = () => new mongoose.Types.ObjectId(ids.product);

  it('skips a document changed since the migration, and restores the rest', async () => {
    const { backupFile } = await migrateShop();
    await mongoose.connection.collection('products').updateOne({ _id: productId() }, { $set: { stock: 2 } });

    const outcome = await restore(mongoose.connection, backupFile, { apply: true, log: quiet });

    assert.equal(outcome.restored, 3);
    assert.equal(outcome.skipped.length, 1);
    assert.match(outcome.skipped[0], new RegExp(`^products ${ids.product}: changed since the migration`));
    const [product] = await raw('products');
    assert.ok(product._id instanceof mongoose.Types.ObjectId, 'left as the app has it');
    assert.equal(product.stock, 2);
    assert.equal((await raw('coupons'))[0]._id, ids.coupon, 'unchanged documents are restored');
  });

  it('never recreates a document the app deleted after a done migration', async () => {
    const migrated = await migrateShop();
    const { backupFile } = migrated;
    assert.deepEqual([...new Set(journalOf(migrated).map((e) => e.state))].sort(), ['done', 'started']);
    await mongoose.connection.collection('products').deleteOne({ _id: productId() });

    const outcome = await restore(mongoose.connection, backupFile, { apply: true, force: true, log: quiet });

    assert.match(outcome.skipped.join('\n'), /deleted since the migration, not recreated/);
    assert.equal((await raw('products')).length, 0);
  });

  it('does not recreate a transactional swap that committed before a crash, then was deleted by the app', async () => {
    const migrated = await migrateShop();
    const started = journalOf(migrated).filter((e) => e.state === 'started');
    assert.ok(started.every((e) => e.idChanged === true && e.transactional === true), 'each swap is journalled as transactional');
    dropDoneEntries(migrated.journalFile);
    await mongoose.connection.collection('products').deleteOne({ _id: productId() });

    const outcome = await restore(mongoose.connection, migrated.backupFile, { apply: true, log: quiet });

    assert.equal(outcome.recreated, 0);
    assert.deepEqual(outcome.ambiguous, []);
    assert.match(outcome.skipped.join('\n'), new RegExp(`products ${ids.product}: interrupted, but that write either committed whole or changed nothing`));
    assert.equal((await raw('products')).length, 0);
    assert.equal(outcome.restored, 3, 'the documents still present are restored');
  });

  it('with --force-restore overwrites a document changed since', async () => {
    const { backupFile } = await migrateShop();
    await mongoose.connection.collection('products').updateOne({ _id: productId() }, { $set: { stock: 2 } });

    const { host, port, name } = mongoose.connection;
    const env = { ...process.env, MONGODB_URI: `mongodb://${host}:${port}/${name}` };
    const res = await new Promise((resolve) =>
      execFile(process.execPath, [SCRIPT, `--confirm-db=${name}`, `--restore=${backupFile}`, '--force-restore', '--apply'], { env }, (error, stdout, stderr) =>
        resolve({ code: error ? error.code : 0, stdout, stderr })
      )
    );

    assert.equal(res.code, 0, res.stderr + res.stdout);
    const [product] = await raw('products');
    assert.equal(product._id, ids.product);
    assert.equal(product.stock, 5);
  });
});

describe('migrate-string-ids: write errors are logged without customer data', () => {
  it('describes a duplicate-key error by code and index only', async () => {
    const users = mongoose.connection.collection('users');
    await mongoose.model('User').init();
    await users.insertOne({ email: 'shopper@example.com' });
    const err = await users.insertOne({ email: 'shopper@example.com' }).catch((e) => e);
    assert.match(err.message, /shopper@example\.com/, 'the raw message does hold the email');

    const line = describeWriteError(err);

    assert.equal(line, 'error 11000 on index (email)');
  });

  it('a failed re-insert logs no email, value or database message', async () => {
    const hex = '6964acb05f8d291f40392a99';
    await importAsJson('users', [{ _id: hex, fullName: 'Imported Shopper', email: 'imported.shopper@example.com', role: 'customer' }]);
    const lines = [];
    // Something takes the new ObjectId _id after the scan, so the re-insert hits a duplicate key
    const log = async (line) => {
      lines.push(line);
      if (line.includes('Backup written')) {
        await mongoose.connection.collection('users').insertOne({ _id: new mongoose.Types.ObjectId(hex), email: 'other.shopper@example.com' });
      }
    };

    const outcome = await migrate(mongoose.connection, { apply: true, backupDir, log });

    assert.equal(outcome.transactions, true);
    assert.deepEqual(outcome.failed, [`users ${hex}: error 11000 on index (_id) (left as it was)`]);
    const text = lines.join('\n');
    assert.doesNotMatch(text, /@example\.com|E11000|dup key|keyValue|Imported Shopper/);
    const [intact] = await raw('users', { _id: hex });
    assert.deepEqual(
      { ...intact },
      { _id: hex, fullName: 'Imported Shopper', email: 'imported.shopper@example.com', role: 'customer' },
      'the transaction rolled back: the document is exactly as before'
    );
    assert.deepEqual(journalOf(outcome).map((e) => e.state), ['started', 'rolled-back']);
  });
});

describe('migrate-string-ids on a server without transactions', () => {
  let standalone;
  let conn;
  before(async () => {
    standalone = await MongoMemoryServer.create();
    conn = await mongoose.createConnection(standalone.getUri(), { dbName: 'standalone-test' }).asPromise();
    for (const model of Object.values(mongoose.models)) conn.model(model.modelName, model.schema);
  });
  after(async () => {
    await conn.close();
    await standalone.stop();
  });

  it('journals a failed put-back as rollback-failed, and restore recreates the document', async () => {
    await conn.collection('categories').insertOne(JSON.parse(JSON.stringify({ _id: ids.category, name: 'Rings', slug: 'rings' })));
    const { Collection } = mongoose.mongo;
    const realInsert = Collection.prototype.insertOne;
    // Every insert into categories fails: the converted copy, the put-back and its retry
    Collection.prototype.insertOne = function (doc, options) {
      if (this.collectionName === 'categories') return Promise.reject(Object.assign(new Error('disk full'), { code: 14031 }));
      return realInsert.call(this, doc, options);
    };
    let outcome;
    try {
      outcome = await migrate(conn, { apply: true, backupDir, log: quiet });
    } finally {
      Collection.prototype.insertOne = realInsert;
    }

    assert.equal(outcome.transactions, false);
    assert.equal(await conn.collection('categories').countDocuments(), 0, 'the document is gone from the database');
    const journal = journalOf(outcome);
    assert.deepEqual(journal.map((e) => e.state), ['started', 'rollback-failed']);
    assert.equal(journal[1].removed._id, ids.category, 'the journal holds the removed document');
    assert.equal(fs.statSync(outcome.journalFile).mode & 0o777, 0o600);
    assert.equal(outcome.failed.length, 1);
    assert.ok(outcome.failed[0].includes(outcome.journalFile), 'the log line names the journal');
    assert.ok(outcome.failed[0].includes(`--restore=${outcome.backupFile} --apply`), 'and the restore command');

    const restored = await restore(conn, outcome.backupFile, { apply: true, log: quiet });

    assert.equal(restored.recreated, 1, JSON.stringify(restored));
    const all = await conn.collection('categories').find({}).toArray();
    assert.deepEqual(all, [{ _id: ids.category, name: 'Rings', slug: 'rings' }]);
  });

  it('converts a string _id with delete + insert when nothing fails', async () => {
    await conn.collection('categories').deleteMany({});
    await conn.collection('categories').insertOne({ _id: ids.category, name: 'Rings', slug: 'rings' });

    const outcome = await migrate(conn, { apply: true, backupDir, log: quiet });

    assert.equal(outcome.changed, 1);
    const [category] = await conn.collection('categories').find({}).toArray();
    assert.ok(category._id instanceof mongoose.Types.ObjectId);
  });

  it('lists a non-transactional swap stopped at started as ambiguous, recreates it only with --recreate, and only once', async () => {
    await conn.collection('categories').deleteMany({});
    await conn.collection('categories').insertOne({ _id: ids.category, name: 'Rings', slug: 'rings' });
    const migrated = await migrate(conn, { apply: true, backupDir, log: quiet });
    assert.deepEqual(
      journalOf(migrated).filter((e) => e.state === 'started').map((e) => [e.idChanged, e.transactional]),
      [[true, false]]
    );
    // A crash between the delete and the insert looks like this: no 'done', and the document is gone
    dropDoneEntries(migrated.journalFile);
    await conn.collection('categories').deleteMany({});

    const listed = await restore(conn, migrated.backupFile, { apply: true, log: quiet });
    assert.deepEqual(listed.ambiguous, [`categories:${ids.category}`]);
    assert.equal(listed.recreated, 0);
    assert.equal(await conn.collection('categories').countDocuments(), 0, 'not recreated without the flag');

    const env = { ...process.env, MONGODB_URI: `${standalone.getUri()}standalone-test` };
    const res = await new Promise((resolve) =>
      execFile(
        process.execPath,
        [SCRIPT, '--confirm-db=standalone-test', `--restore=${migrated.backupFile}`, `--recreate=categories:${ids.category}`, '--apply'],
        { env },
        (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr })
      )
    );
    assert.equal(res.code, 0, res.stderr + res.stdout);
    assert.deepEqual(await conn.collection('categories').find({}).toArray(), [{ _id: ids.category, name: 'Rings', slug: 'rings' }]);
    assert.equal(journalOf(migrated).at(-1).state, 'recreated');

    const again = await restore(conn, migrated.backupFile, { apply: true, recreate: [`categories:${ids.category}`], log: quiet });
    assert.equal(again.recreated, 0);
    assert.match(again.skipped.join('\n'), /already recreated by an earlier restore/);
    assert.equal(await conn.collection('categories').countDocuments(), 1);
  });
});

describe('migrate-string-ids command line', () => {
  const run = (args) =>
    new Promise((resolve) => {
      const { host, port, name } = mongoose.connection;
      const env = { ...process.env, MONGODB_URI: `mongodb://${host}:${port}/${name}` };
      execFile(process.execPath, [SCRIPT, ...args], { env }, (error, stdout, stderr) =>
        resolve({ code: error ? error.code : 0, stdout, stderr })
      );
    });

  it('refuses a --confirm-db that is not the connected database, and changes nothing', async () => {
    await importAsJson('categories', [{ _id: ids.category, name: 'Rings', slug: 'rings' }]);

    const res = await run(['--confirm-db=vasukriti', '--apply']);

    assert.equal(res.code, 1);
    assert.match(res.stderr, /does not match the connected database "vasukriti-test"/);
    assert.equal((await raw('categories'))[0]._id, ids.category);
  });

  it('dry run prints the per-collection table and changes nothing', async () => {
    await importAsJson('categories', [{ _id: ids.category, name: 'Rings', slug: 'rings', createdAt: iso(0) }]);

    const res = await run(['--confirm-db=vasukriti-test']);

    assert.equal(res.code, 0, res.stderr);
    assert.match(res.stdout, /dry run/);
    assert.match(res.stdout, /categories\s+1\s+1\s+0\s+1/);
    assert.equal((await raw('categories'))[0]._id, ids.category);
  });
});
