/**
 * Boots the Express app against an in-memory MongoDB, with dummy configuration only.
 * Nothing here reads .env files or reaches a real database, mail server or Razorpay.
 */
const crypto = require('node:crypto');

// Dummy values, set before any app module is loaded (some read them at load time)
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error';
process.env.JWT_SECRET = 'test-jwt-secret-dummy-0123456789abcdef';
process.env.JWT_REFRESH_SECRET = 'test-jwt-refresh-secret-dummy-0123456789';
// The lowest cost the app allows: hashing is the slow part of a test
process.env.BCRYPT_ROUNDS = '10';
process.env.RAZORPAY_KEY_ID = 'rzp_test_dummykey';
process.env.RAZORPAY_KEY_SECRET = 'dummy-razorpay-key-secret';
process.env.RAZORPAY_WEBHOOK_SECRET = 'dummy-razorpay-webhook-secret';
process.env.FRONTEND_URL = 'http://localhost:3000';
// Mail counts as configured (the transport is stubbed below); nothing ever connects to it
process.env.EMAIL_HOST = '127.0.0.1';
process.env.EMAIL_PORT = '1';
process.env.EMAIL_USER = 'dummy-mail-user@example.com';
process.env.EMAIL_PASS = 'dummy-mail-password';
delete process.env.EMAIL_FROM;
delete process.env.GOOGLE_CLIENT_ID;
// The address help services (PIN code, current location) never reach the internet in tests
process.env.LOCATION_LOOKUP = 'off';
delete process.env.AUTO_VERIFY_EMAIL;
delete process.env.MONGODB_URI;
// Shiprocket is not set up unless a test sets it (and then its fetch is always a fake)
for (const key of Object.keys(process.env)) if (key.startsWith('SHIPROCKET_')) delete process.env[key];

const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongod;
let ipCounter = 0;

/** Starts MongoDB in memory, connects mongoose and returns the app. Mail sends are stubbed. */
const startTestApp = async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'vasukriti-test' });

  const transporter = require('../../src/config/email');
  transporter.sendMail = async () => ({ messageId: 'stubbed' });

  const app = require('../../src/app');
  // Build the unique indexes now (orderNumber, sku, email), so tests see them enforced
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  return app;
};

const stopTestApp = async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
};

/**
 * Empties every collection and the response cache.
 * @param {{ keep?: string[] }} [options] collection names to leave alone, e.g. ['users'] so a
 *   file can create its users once (password hashing is the slow part of a test); keeping
 *   'users' keeps 'sessions' too
 */
const resetDb = async ({ keep = [] } = {}) => {
  const { cacheService } = require('../../src/middleware/cache.middleware');
  cacheService.clear();
  // Per-user limits (orders, reviews) would otherwise carry over between cases sharing a user
  require('../../src/middleware/rateLimit.middleware').resetRateLimits();
  require('../../src/middleware/loginThrottle').resetLoginThrottle();
  // Kept users keep their sign-in sessions, so tokens made in before() stay valid
  if (keep.includes('users') && !keep.includes('sessions')) keep = [...keep, 'sessions'];
  await Promise.all(
    Object.values(mongoose.connection.collections)
      .filter((collection) => !keep.includes(collection.collectionName))
      .map((collection) => collection.deleteMany({}))
  );
};

/**
 * A distinct client address per call. The app trusts one proxy hop, so X-Forwarded-For
 * decides the rate-limit key, and tests do not share limiter buckets unless they mean to.
 */
const nextIp = () => {
  ipCounter += 1;
  return `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
};

/** supertest agent wrapper that sends a fresh client IP and, optionally, a Bearer token. */
const api = (app, token, ip = nextIp()) => {
  const withHeaders = (req) => {
    req.set('X-Forwarded-For', ip);
    if (token) req.set('Authorization', `Bearer ${token}`);
    return req;
  };
  return {
    get: (url) => withHeaders(request(app).get(url)),
    post: (url) => withHeaders(request(app).post(url)),
    put: (url) => withHeaders(request(app).put(url)),
    patch: (url) => withHeaders(request(app).patch(url)),
    delete: (url) => withHeaders(request(app).delete(url)),
  };
};

let userCounter = 0;

/**
 * Creates a user directly in the database, signs them in, and returns the user with the
 * session's access token, refresh token and id.
 */
const createUser = async ({ role = 'customer', isVerified = true, ...rest } = {}) => {
  const User = require('../../src/models/User');
  const { createSession } = require('../../src/utils/sessions');
  userCounter += 1;
  const user = await User.create({
    fullName: `Test User ${userCounter}`,
    email: `user${userCounter}-${crypto.randomBytes(3).toString('hex')}@example.com`,
    password: 'Kesar-Jhumka-26',
    role,
    isVerified,
    ...rest,
  });
  const session = await createSession(user, { method: 'password' });
  return { user, token: session.token, refreshToken: session.refreshToken, sessionId: session.sessionId };
};

let categoryCounter = 0;

const createCategory = async (overrides = {}) => {
  const Category = require('../../src/models/Category');
  categoryCounter += 1;
  return Category.create({ name: `Category ${categoryCounter}`, ...overrides });
};

let productCounter = 0;

const createProduct = async (overrides = {}) => {
  const Product = require('../../src/models/Product');
  productCounter += 1;
  const category = overrides.category || (await createCategory())._id;
  return Product.create({
    name: `Test Ring ${productCounter}`,
    description: 'A fake product used only by the test suite',
    price: 1000,
    sku: `TEST-${productCounter}-${crypto.randomBytes(2).toString('hex')}`,
    stock: 5,
    images: [{ url: 'https://example.com/ring.jpg' }],
    ...overrides,
    category,
  });
};

const shippingAddress = () => ({
  fullName: 'Test Buyer',
  phone: '9999999999',
  addressLine1: '1 Test Street',
  city: 'Testville',
  state: 'Test State',
  pincode: '110001',
});

/** A valid POST /orders body. */
const orderBody = (items, overrides = {}) => ({
  items,
  shippingAddress: shippingAddress(),
  paymentMethod: 'cod',
  ...overrides,
});

module.exports = {
  startTestApp,
  stopTestApp,
  resetDb,
  api,
  nextIp,
  createUser,
  createCategory,
  createProduct,
  shippingAddress,
  orderBody,
};
