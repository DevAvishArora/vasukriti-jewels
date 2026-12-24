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

describe('uploads that fail never take the server down', () => {
  const cloudinary = require('../src/config/cloudinary');
  const { Writable } = require('node:stream');
  /** A large but valid PNG: the 1px PNG's bytes padded out to `bytes`. */
  const pngOf = (bytes) => Buffer.concat([PNG_1PX, Buffer.alloc(bytes - PNG_1PX.length)]);
  const stillServing = async () => {
    const res = await api(app, staff.token)
      .post('/api/upload/image')
      .attach('image', PNG_1PX, { filename: 'after.png', contentType: 'image/png' });
    assert.equal(res.status, 200, 'the API still takes uploads afterwards');
  };
  let original;
  before(() => {
    original = cloudinary.uploader.upload_stream;
  });
  after(() => {
    cloudinary.uploader.upload_stream = original;
  });
  beforeEach(() => {
    cloudinary.uploader.upload_stream = original;
  });

  it('answers 413 with a plain message for an image over 5 MB, keeps nothing and stays up', async () => {
    const res = await api(app, staff.token)
      .post('/api/upload/image')
      .field('folder', 'products')
      .attach('image', pngOf(5 * 1024 * 1024 + 1), { filename: 'phone-photo.png', contentType: 'image/png' });
    assert.equal(res.status, 413);
    assert.equal(res.body.success, false);
    assert.match(res.body.message, /5 MB or smaller/);
    assert.equal(calls.cloudinaryUploads.length, 0);
    await stillServing();
  });

  it('takes an image of exactly 5 MB', async () => {
    const res = await api(app, staff.token)
      .post('/api/upload/image')
      .attach('image', pngOf(5 * 1024 * 1024), { filename: 'max.png', contentType: 'image/png' });
    assert.equal(res.status, 200, res.body.message);
    assert.equal(calls.cloudinaryUploads[0].bytes, 5 * 1024 * 1024);
  });

  it('streams several large images in one request', async () => {
    let req = api(app, staff.token).post('/api/upload/images').field('folder', 'products');
    for (let i = 0; i < 4; i += 1) {
      req = req.attach('images', pngOf(4 * 1024 * 1024), { filename: `p${i}.png`, contentType: 'image/png' });
    }
    const res = await req;
    assert.equal(res.status, 200, res.body.message);
    assert.equal(res.body.data.length, 4);
    assert.ok(calls.cloudinaryUploads.every((c) => c.bytes === 4 * 1024 * 1024 && c.options.folder === 'products'));
  });

  it('refuses a wrong type, an empty file and a too-short file with 400', async () => {
    const cases = [
      [Buffer.from('%PDF-1.7 not an image at all'), 'doc.pdf', 'application/pdf'],
      [Buffer.from('GIF8'), 'short.gif', 'image/gif'],
      [Buffer.alloc(0), 'empty.png', 'image/png'],
      [Buffer.from('<?xml version="1.0"?><svg/>'), 'x.jpg', 'image/jpeg'],
    ];
    for (const [bytes, filename, contentType] of cases) {
      const res = await api(app, staff.token).post('/api/upload/image').attach('image', bytes, { filename, contentType });
      assert.equal(res.status, 400, filename);
      assert.equal(res.body.success, false, filename);
    }
    assert.equal(calls.cloudinaryUploads.length, 0);
    await stillServing();
  });

  it('answers 502 when Cloudinary reports an error', async () => {
    cloudinary.uploader.upload_stream = (options, callback) =>
      new Writable({
        write(chunk, encoding, done) {
          done();
        },
        final(done) {
          callback(new Error('Cloudinary is down'));
          done();
        },
      });
    const res = await api(app, staff.token)
      .post('/api/upload/image')
      .attach('image', PNG_1PX, { filename: 'ring.png', contentType: 'image/png' });
    assert.equal(res.status, 502);
    assert.equal(res.body.message, 'The image could not be stored. Please try again.');
    cloudinary.uploader.upload_stream = original;
    await stillServing();
  });

  it('answers 502 when the Cloudinary stream breaks mid-file', async () => {
    cloudinary.uploader.upload_stream = () =>
      new Writable({
        write(chunk, encoding, done) {
          done(new Error('socket hang up'));
        },
      });
    const res = await api(app, staff.token)
      .post('/api/upload/image')
      .attach('image', pngOf(1024 * 1024), { filename: 'ring.png', contentType: 'image/png' });
    assert.equal(res.status, 502);
    cloudinary.uploader.upload_stream = original;
    await stillServing();
  });

  it('answers 502 when the Cloudinary client throws', async () => {
    cloudinary.uploader.upload_stream = () => {
      throw new Error('Must supply api_key');
    };
    const res = await api(app, staff.token)
      .post('/api/upload/image')
      .attach('image', PNG_1PX, { filename: 'ring.png', contentType: 'image/png' });
    assert.equal(res.status, 502);
    cloudinary.uploader.upload_stream = original;
    await stillServing();
  });

  it('removes what it stored when a folder sent after the file is not allowed', async () => {
    const res = await api(app, staff.token)
      .post('/api/upload/image')
      .attach('image', PNG_1PX, { filename: 'ring.png', contentType: 'image/png' })
      .field('folder', '../elsewhere');
    assert.equal(res.status, 400);
    assert.equal(res.body.message, 'Invalid upload folder');
    assert.equal(calls.cloudinaryDestroys.length, 1);
  });

  it('removes the images already stored when a later one in the same request is too large', async () => {
    const res = await api(app, staff.token)
      .post('/api/upload/images')
      .attach('images', PNG_1PX, { filename: 'ok.png', contentType: 'image/png' })
      .attach('images', pngOf(5 * 1024 * 1024 + 10), { filename: 'big.png', contentType: 'image/png' });
    assert.equal(res.status, 413);
    assert.equal(calls.cloudinaryDestroys.length, calls.cloudinaryUploads.length);
    await stillServing();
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
