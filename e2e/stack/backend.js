/**
 * Child process: the real backend app on an in-memory MongoDB, seeded, listening on E2E_API_PORT.
 *
 * Every secret is a dummy set here; no .env file is read (dotenv is only loaded by server.js, which
 * this does not use). Mail is replaced by a transport that never sends. Passwords for the seeded
 * admin, staff and customer arrive in the environment from stack.js and are never printed.
 * When ready it prints one line: `E2E_BACKEND_READY <json>` with the seeded ids.
 *
 * With E2E_SHIPROCKET_MODE=1 it is the second backend: the same app with Shiprocket set up
 * (dummy SHIPROCKET_* values) against the fake Shiprocket of the backend tests
 * (backend/test/helpers/fakeShiprocket.js), on the FIRST backend's database (E2E_MONGO_URI), not
 * seeded. Specs that need Shiprocket send the browser's API calls here (shiprocket.spec.ts); every
 * other spec talks to the first backend, where Shiprocket is not set up. The real Shiprocket is
 * never reached: its fetch is the fake's.
 */
const path = require('node:path');

const BACKEND = path.resolve(__dirname, '../../backend');
const fromBackend = (m) => require(path.join(BACKEND, 'node_modules', m));

const port = Number(process.env.E2E_API_PORT);
const frontendUrl = process.env.E2E_BASE_URL;

Object.assign(process.env, {
  NODE_ENV: 'development',
  AUTO_VERIFY_EMAIL: 'true',
  // PIN code and location lookups answer 503 (as when the services are down); the tests that
  // need an answer stub the browser's call to /api/location instead
  LOCATION_LOOKUP: 'off',
  PORT: String(port),
  FRONTEND_URL: frontendUrl,
  JWT_SECRET: 'e2e-dummy-jwt-secret-0123456789abcdefghij',
  JWT_REFRESH_SECRET: 'e2e-dummy-jwt-refresh-secret-0123456789ab',
  // Mail counts as configured; the transport is replaced below and never connects (port 1 on
  // this machine, refused at once, so even the boot-time check stays local)
  EMAIL_HOST: '127.0.0.1',
  EMAIL_PORT: '1',
  EMAIL_USER: 'e2e-dummy-mail-user@shop.e2e.test',
  EMAIL_PASS: 'e2e-dummy-mail-password',
  RAZORPAY_KEY_ID: 'rzp_test_e2edummykey',
  RAZORPAY_KEY_SECRET: 'e2e-dummy-razorpay-key-secret',
  RAZORPAY_WEBHOOK_SECRET: 'e2e-dummy-razorpay-webhook-secret',
  CLOUDINARY_CLOUD_NAME: 'e2e-dummy',
  CLOUDINARY_API_KEY: 'e2e-dummy',
  CLOUDINARY_API_SECRET: 'e2e-dummy',
  LOG_LEVEL: 'warn',
});
for (const key of ['MONGODB_URI', 'SENDGRID_API_KEY', 'EMAIL_FROM', 'GOOGLE_CLIENT_ID']) delete process.env[key];
for (const key of Object.keys(process.env)) if (key.startsWith('SHIPROCKET_')) delete process.env[key];

const SHIPROCKET_MODE = process.env.E2E_SHIPROCKET_MODE === '1';
if (SHIPROCKET_MODE) {
  Object.assign(process.env, {
    SHIPROCKET_EMAIL: 'api-user@shop.e2e.test',
    SHIPROCKET_PASSWORD: 'e2e-dummy-shiprocket-password',
    SHIPROCKET_PICKUP_LOCATION: 'E2E Workshop',
    SHIPROCKET_PICKUP_PINCODE: '302001',
    SHIPROCKET_WEBHOOK_TOKEN: process.env.E2E_SHIPROCKET_WEBHOOK_TOKEN,
  });
}

/** The fake Shiprocket answers every Shiprocket call of the second backend. */
const installFakeShiprocket = () => {
  const { createFakeShiprocket } = require(path.join(BACKEND, 'test/helpers/fakeShiprocket'));
  const { setShiprocketFetch } = require(path.join(BACKEND, 'src/utils/shiprocket'));
  const fake = createFakeShiprocket({ email: process.env.SHIPROCKET_EMAIL, password: process.env.SHIPROCKET_PASSWORD });
  setShiprocketFetch(fake.fetch);
};

/**
 * Cloudinary and Razorpay never see a request. An upload "stores" the file and answers with one of
 * the frontend's own public images, so the admin form can show it. Razorpay orders get a fake id;
 * the browser side of Razorpay is faked by the tests (fixtures.ts), never loaded.
 */
const installThirdPartyStubs = () => {
  const { Writable } = require('node:stream');
  const cloudinary = require(path.join(BACKEND, 'src/config/cloudinary'));
  let uploads = 0;
  cloudinary.uploader.upload_stream = (options, callback) =>
    new Writable({
      write(chunk, encoding, done) {
        done();
      },
      final(done) {
        uploads += 1;
        callback(null, {
          secure_url: `/images/hero-${(uploads % 3) + 1}.jpg`,
          public_id: `${options.folder}/e2e-upload-${uploads}`,
          width: 800,
          height: 800,
          format: 'jpg',
        });
        done();
      },
    });
  cloudinary.uploader.destroy = async () => ({ result: 'ok' });

  const { setRazorpayClient } = require(path.join(BACKEND, 'src/controllers/paymentController'));
  let razorpayOrders = 0;
  setRazorpayClient({
    orders: {
      create: async (options) => {
        razorpayOrders += 1;
        return { id: `order_e2e${razorpayOrders}`, status: 'created', ...options };
      },
    },
    payments: {
      fetch: async (id) => ({ id, status: 'failed', amount: 0, currency: 'INR' }),
    },
  });
};

/**
 * The e2e mailbox: GET /mail?to=<address> lists what the shop "sent" there, newest last. It is a
 * separate server on its own port, never part of the app, and only exists in this test process.
 */
const startMailbox = (mailbox) => {
  const http = require('node:http');
  http
    .createServer((req, res) => {
      const to = new URL(req.url, 'http://x').searchParams.get('to') || '';
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(mailbox.filter((m) => m.to.toLowerCase().includes(to.toLowerCase()))));
    })
    .listen(Number(process.env.E2E_MAILBOX_PORT), '127.0.0.1');
};

const main = async () => {
  const { MongoMemoryServer } = fromBackend('mongodb-memory-server');
  const mongoose = fromBackend('mongoose');

  // The Shiprocket backend shares the first backend's database
  const mongod = SHIPROCKET_MODE ? null : await MongoMemoryServer.create();
  const mongoUri = SHIPROCKET_MODE ? process.env.E2E_MONGO_URI : mongod.getUri();
  await mongoose.connect(mongoUri, { dbName: 'vasukriti-e2e' });

  // A transport that never sends: mail is kept in memory, and tests read it from the mailbox below
  const transporter = require(path.join(BACKEND, 'src/config/email'));
  const mailbox = [];
  transporter.sendMail = async (mail) => {
    mailbox.push({ to: String(mail.to), subject: mail.subject, html: mail.html || '', text: mail.text || '', at: Date.now() });
    return { messageId: `e2e-${mailbox.length}` };
  };
  if (!SHIPROCKET_MODE) startMailbox(mailbox);

  installThirdPartyStubs();
  if (SHIPROCKET_MODE) installFakeShiprocket();

  const app = require(path.join(BACKEND, 'src/app'));
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));

  let seeded = {};
  if (!SHIPROCKET_MODE) {
    const { seed } = require('./seed');
    seeded = await seed({
      adminPassword: process.env.E2E_ADMIN_PASSWORD,
      staffPassword: process.env.E2E_STAFF_PASSWORD,
      customerPassword: process.env.E2E_CUSTOMER_PASSWORD,
    });
  }

  const server = app.listen(port, '127.0.0.1', () => {
    // The database address, for the Shiprocket backend (in memory, this machine only)
    if (!SHIPROCKET_MODE) process.stdout.write(`E2E_MONGO_URI ${mongoUri}\n`);
    process.stdout.write(`E2E_BACKEND_READY ${JSON.stringify(seeded)}\n`);
  });

  const stop = async () => {
    server.close();
    await mongoose.disconnect().catch(() => {});
    if (mongod) await mongod.stop().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  // The parent going away (a crashed runner) must not leave mongod behind
  process.on('disconnect', stop);
};

main().catch((error) => {
  process.stderr.write(`E2E backend failed to start: ${error.stack || error.message}\n`);
  process.exit(1);
});
