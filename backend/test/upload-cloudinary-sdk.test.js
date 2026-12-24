/**
 * Uploads through the real Cloudinary client, pointed at a local HTTP server that plays Cloudinary
 * (no request leaves the machine, and the credentials are dummies). The other upload tests replace
 * the client with a stub; this file proves what the stub cannot: that a failed, oversized or
 * aborted upload never leaves the client's internal promise rejected unhandled (which used to shut
 * the API down) and that the API keeps answering afterwards.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

/** What the fake Cloudinary does with the next upload: answer it, refuse it, or never answer. */
let mode = 'ok';
const seen = { uploads: 0, closedEarly: 0, destroys: 0 };

const fakeCloudinary = http.createServer((req, res) => {
  if (req.url.endsWith('/image/destroy')) {
    seen.destroys += 1;
    req.resume();
    req.on('end', () => res.end(JSON.stringify({ result: 'ok' })));
    return;
  }
  seen.uploads += 1;
  let finished = false;
  req.on('data', () => {});
  req.on('close', () => {
    if (!finished) seen.closedEarly += 1;
  });
  req.on('end', () => {
    finished = true;
    if (mode === 'hang') return;
    res.setHeader('Content-Type', 'application/json');
    if (mode === 'reject') {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: { message: 'Invalid image file' } }));
      return;
    }
    res.end(
      JSON.stringify({
        secure_url: 'https://res.cloudinary.test/products/sdk.png',
        public_id: `products/sdk-${seen.uploads}`,
        width: 1,
        height: 1,
        format: 'png',
      })
    );
  });
});

const rejections = [];
const onRejection = (reason) => rejections.push(reason);

let app;
let staff;
let helpers;
let PNG_1PX;

const settle = () => new Promise((resolve) => setTimeout(resolve, 150));
const pngOf = (bytes) => Buffer.concat([PNG_1PX, Buffer.alloc(bytes - PNG_1PX.length)]);

before(async () => {
  await new Promise((resolve) => fakeCloudinary.listen(0, '127.0.0.1', resolve));
  const { port } = fakeCloudinary.address();
  // Dummy credentials; the upload prefix sends every API call to the fake server above. Set
  // before the Cloudinary client is first loaded, as it reads them then.
  process.env.CLOUDINARY_URL = `cloudinary://dummykey:dummysecret@e2ecloud?upload_prefix=http://127.0.0.1:${port}`;
  process.env.CLOUDINARY_CLOUD_NAME = 'e2ecloud';
  process.env.CLOUDINARY_API_KEY = 'dummykey';
  process.env.CLOUDINARY_API_SECRET = 'dummysecret';
  helpers = require('./helpers/setup');
  ({ PNG_1PX } = require('./helpers/stubs'));
  app = await helpers.startTestApp();
  await helpers.resetDb();
  staff = await helpers.createUser({ role: 'staff' });
  process.on('unhandledRejection', onRejection);
});

after(async () => {
  process.removeListener('unhandledRejection', onRejection);
  await helpers.stopTestApp();
  fakeCloudinary.closeAllConnections?.();
  await new Promise((resolve) => fakeCloudinary.close(resolve));
});

beforeEach(() => {
  mode = 'ok';
  rejections.length = 0;
});

const uploadOne = (file = PNG_1PX, folder = 'products') =>
  helpers
    .api(app, staff.token)
    .post('/api/upload/image')
    .field('folder', folder)
    .attach('image', file, { filename: 'ring.png', contentType: 'image/png' });

const assertStillServing = async () => {
  mode = 'ok';
  const res = await uploadOne();
  assert.equal(res.status, 200, `the API still takes uploads: ${res.body.message}`);
  assert.equal(res.body.data.url, 'https://res.cloudinary.test/products/sdk.png');
};

describe('uploads through the real Cloudinary client', () => {
  it('stores an image', async () => {
    const res = await uploadOne();
    assert.equal(res.status, 200, res.body.message);
    assert.match(res.body.data.publicId, /^products\/sdk-/);
  });

  it('answers 502 when Cloudinary refuses the image, with no unhandled rejection', async () => {
    mode = 'reject';
    const res = await uploadOne();
    assert.equal(res.status, 502);
    assert.equal(res.body.message, 'The image could not be stored. Please try again.');
    await settle();
    assert.deepEqual(rejections, []);
    await assertStillServing();
  });

  it('answers 413 for an oversized image, closes the Cloudinary request, with no unhandled rejection', async () => {
    const closedBefore = seen.closedEarly;
    const res = await uploadOne(pngOf(5 * 1024 * 1024 + 1));
    assert.equal(res.status, 413);
    await settle();
    assert.equal(seen.closedEarly, closedBefore + 1, 'the half-sent Cloudinary request was closed');
    assert.deepEqual(rejections, []);
    await assertStillServing();
  });

  it('survives a client that goes away mid-upload, with no unhandled rejection', async () => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const closedBefore = seen.closedEarly;
    const boundary = '----vasukriti-abort-test';
    await new Promise((resolve) => {
      const req = http.request({
        host: '127.0.0.1',
        port: server.address().port,
        path: '/api/upload/image',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${staff.token}`,
          'X-Forwarded-For': '10.200.0.1',
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': String(3 * 1024 * 1024),
        },
      });
      req.on('error', () => resolve());
      req.write(`--${boundary}\r\nContent-Disposition: form-data; name="folder"\r\n\r\nproducts\r\n`);
      req.write(`--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="ring.png"\r\nContent-Type: image/png\r\n\r\n`);
      req.write(pngOf(256 * 1024));
      // Give the API time to start streaming to Cloudinary, then drop the connection
      setTimeout(() => {
        req.destroy();
        resolve();
      }, 200);
    });
    await settle();
    await settle();
    assert.equal(seen.closedEarly, closedBefore + 1, 'the abandoned Cloudinary request was closed');
    assert.deepEqual(rejections, []);
    await new Promise((resolve) => server.close(resolve));
    await assertStillServing();
  });

  it('removes a stored image through the client when a late folder is refused, with no unhandled rejection', async () => {
    const destroysBefore = seen.destroys;
    const res = await helpers
      .api(app, staff.token)
      .post('/api/upload/image')
      .attach('image', PNG_1PX, { filename: 'ring.png', contentType: 'image/png' })
      .field('folder', 'not-a-folder');
    assert.equal(res.status, 400);
    await settle();
    assert.equal(seen.destroys, destroysBefore + 1);
    assert.deepEqual(rejections, []);
  });
});
