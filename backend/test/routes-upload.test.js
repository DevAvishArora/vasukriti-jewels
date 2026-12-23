/**
 * Image uploads with Cloudinary stubbed (helpers/stubs.js): nothing leaves the machine.
 * Role and file-type refusals are in accounts.test.js (BE-18).
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, stopTestApp, resetDb, api, createUser } = require('./helpers/setup');
const { installStubs, calls, PNG_1PX } = require('./helpers/stubs');

let app;
let staff;

before(async () => {
  app = await startTestApp();
  installStubs();
  await resetDb();
  staff = await createUser({ role: 'staff' });
});
after(stopTestApp);
beforeEach(() => {
  calls.cloudinaryUploads.length = 0;
  calls.cloudinaryDestroys.length = 0;
});

describe('uploads', () => {
  it('uploads one image into the requested folder and returns its URL and public id', async () => {
    const res = await api(app, staff.token)
      .post('/api/upload/image')
      .field('folder', 'products')
      .attach('image', PNG_1PX, { filename: 'ring.png', contentType: 'image/png' });
    assert.equal(res.status, 200, res.body.message);
    assert.match(res.body.data.url, /^https:\/\//);
    assert.match(res.body.data.publicId, /^products\//);
    assert.equal(calls.cloudinaryUploads[0].options.folder, 'products');
    assert.equal(calls.cloudinaryUploads[0].bytes, PNG_1PX.length);
  });

  it('uploads several images into the default folder', async () => {
    const res = await api(app, staff.token)
      .post('/api/upload/images')
      .attach('images', PNG_1PX, { filename: 'a.png', contentType: 'image/png' })
      .attach('images', PNG_1PX, { filename: 'b.png', contentType: 'image/png' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.length, 2);
    assert.ok(calls.cloudinaryUploads.every((c) => c.options.folder === 'vasukriti-jewels'));
  });

  it('refuses a request without a file, and a file over 5 MB', async () => {
    assert.equal((await api(app, staff.token).post('/api/upload/image')).status, 400);
    assert.equal((await api(app, staff.token).post('/api/upload/images')).status, 400);
    const big = Buffer.concat([PNG_1PX, Buffer.alloc(5 * 1024 * 1024)]);
    const res = await api(app, staff.token)
      .post('/api/upload/image')
      .attach('image', big, { filename: 'big.png', contentType: 'image/png' });
    assert.equal(res.status, 413);
    assert.equal(calls.cloudinaryUploads.length, 0);
  });
});

describe('deleting an uploaded image', () => {
  it('deletes an image by the public id the upload returned (it includes its folder)', async () => {
    const res = await api(app, staff.token).delete('/api/upload/image/products/img1');
    assert.equal(res.status, 200, res.body.message);
    assert.deepEqual(calls.cloudinaryDestroys, ['products/img1']);
  });

  it('answers 400 when Cloudinary has no such image', async () => {
    const res = await api(app, staff.token).delete('/api/upload/image/products/missing-img');
    assert.equal(res.status, 400);
  });

  it('refuses to delete outside the shop\'s upload folders', async () => {
    for (const id of ['other-brand/logo', 'img-without-folder']) {
      const res = await api(app, staff.token).delete(`/api/upload/image/${id}`);
      assert.equal(res.status, 400, id);
    }
    assert.deepEqual(calls.cloudinaryDestroys, []);
  });
});
