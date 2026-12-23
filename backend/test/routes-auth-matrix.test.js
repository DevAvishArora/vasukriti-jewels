/**
 * Every route the app serves, read from the live router (helpers/routes.js), is checked for:
 * - 401 without a token and with a bad token, when it needs a login;
 * - 403 for a customer on an admin-panel route, and for staff on an admin-only route;
 * - staff getting past the role check on admin-panel routes;
 * - an id that is not an ObjectId, and an ObjectId that does not exist: 400 or 404, never 500;
 * - an empty body from an allowed caller: a 4xx or a success, never 500.
 * A route added later is covered here automatically.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { startTestApp, stopTestApp, resetDb, api, createUser } = require('./helpers/setup');
const { installStubs } = require('./helpers/stubs');
const { listRoutes } = require('./helpers/routes');

let app;
const tokens = {};
let routes = [];

before(async () => {
  app = await startTestApp();
  installStubs();
  await resetDb();
  routes = listRoutes();
  tokens.customer = (await createUser()).token;
  tokens.staff = (await createUser({ role: 'staff' })).token;
  tokens.admin = (await createUser({ role: 'admin' })).token;
});
after(stopTestApp);

const OBJECT_ID_PARAMS = new Set(['id', 'orderId', 'productId']);
const VALUES = {
  slug: 'no-such-slug',
  token: 'no-such-token',
  key: 'no-such-key',
  sectionKey: 'no-such-section',
  page: 'no-such-page',
  publicId: 'products/missing-image',
  section: 'no-such-section',
};

/** The route's path with every :param filled; ObjectId params get `id`. */
const fill = (route, id = new mongoose.Types.ObjectId().toString()) =>
  route.path.replace(/[:*](\w+)/g, (match, name) => (OBJECT_ID_PARAMS.has(name) ? id : VALUES[name] || 'x'));

const send = (route, token, url = fill(route)) => {
  const req = api(app, token)[route.method.toLowerCase()](url);
  return ['GET', 'DELETE'].includes(route.method) ? req : req.send({});
};

const label = (route) => `${route.method} ${route.path}`;
const LOGIN = new Set(['user', 'panel', 'admin']);

describe('every route: authentication', () => {
  it('the route list is complete (the app serves at least 140 routes)', () => {
    assert.ok(routes.length >= 140, `only ${routes.length} routes found`);
  });

  it('refuses every login route without a token, and with a bad or expired token, with 401', async () => {
    const jwt = require('jsonwebtoken');
    const expired = jwt.sign({ id: new mongoose.Types.ObjectId() }, process.env.JWT_SECRET, { expiresIn: -10 });
    const failures = [];
    for (const route of routes.filter((r) => LOGIN.has(r.auth))) {
      for (const token of [undefined, 'garbage', expired]) {
        const res = await send(route, token);
        if (res.status !== 401) failures.push(`${label(route)} token=${String(token).slice(0, 8)} -> ${res.status}`);
      }
    }
    assert.deepEqual(failures, []);
  });

  it('refuses a token whose user no longer exists, or is deactivated, with 401', async () => {
    const User = require('../src/models/User');
    const gone = await createUser();
    await User.deleteOne({ _id: gone.user._id });
    const inactive = await createUser({ isActive: false });
    const route = routes.find((r) => r.path === '/api/auth/me');
    assert.equal((await send(route, gone.token)).status, 401);
    assert.equal((await send(route, inactive.token)).status, 401);
  });
});

describe('every route: roles', () => {
  it('refuses a customer on every admin-panel and admin-only route with 403', async () => {
    const failures = [];
    for (const route of routes.filter((r) => r.auth === 'panel' || r.auth === 'admin')) {
      const res = await send(route, tokens.customer);
      if (res.status !== 403) failures.push(`${label(route)} -> ${res.status}`);
    }
    assert.deepEqual(failures, []);
  });

  it('refuses staff on every admin-only route (users, settings, customer status) with 403', async () => {
    const failures = [];
    const adminOnly = routes.filter((r) => r.auth === 'admin');
    assert.ok(adminOnly.length >= 13);
    for (const route of adminOnly) {
      const res = await send(route, tokens.staff);
      if (res.status !== 403) failures.push(`${label(route)} -> ${res.status}`);
    }
    assert.deepEqual(failures, []);
  });

  it('lets staff past the role check on every admin-panel route', async () => {
    const failures = [];
    for (const route of routes.filter((r) => r.auth === 'panel')) {
      const res = await send(route, tokens.staff);
      if ([401, 403].includes(res.status) || res.status >= 500) failures.push(`${label(route)} -> ${res.status}`);
    }
    assert.deepEqual(failures, []);
  });
});

/** The least privileged token the route accepts. */
const allowedToken = (route) =>
  ({ user: tokens.customer, panel: tokens.staff, admin: tokens.admin, optional: undefined, public: undefined })[route.auth];

describe('every route: ids and bodies', () => {
  it('answers 400 or 404 (never 500) for an id that is not an ObjectId', async () => {
    const failures = [];
    for (const route of routes.filter((r) => /:(id|orderId|productId)\b/.test(r.path))) {
      const res = await send(route, allowedToken(route), fill(route, 'not-an-id'));
      if (![400, 404].includes(res.status)) failures.push(`${label(route)} -> ${res.status} ${res.body.message}`);
    }
    assert.deepEqual(failures, []);
  });

  it('answers 400 or 404 (never 500 or a success) for an ObjectId that does not exist', async () => {
    const failures = [];
    for (const route of routes.filter((r) => /:(id|orderId|productId)\b/.test(r.path))) {
      const res = await send(route, allowedToken(route));
      // GET /reviews/product/:productId lists a product's reviews: an empty list is fine there
      if (route.path === '/api/reviews/product/:productId' && res.status === 200) continue;
      if (![400, 404].includes(res.status)) failures.push(`${label(route)} -> ${res.status} ${res.body.message}`);
    }
    assert.deepEqual(failures, []);
  });

  it('never answers 500 to an empty request from an allowed caller', async () => {
    const failures = [];
    for (const route of routes) {
      const res = await send(route, allowedToken(route));
      if (res.status >= 500) failures.push(`${label(route)} -> ${res.status} ${res.body.message}`);
    }
    assert.deepEqual(failures, []);
  });

  it('never answers 500 to a body of the wrong shape (arrays, objects and numbers for text)', async () => {
    const failures = [];
    const junk = { name: { $gt: '' }, code: ['A'], email: 42, status: { a: 1 }, title: [], page: { $ne: null } };
    for (const route of routes.filter((r) => ['POST', 'PUT', 'PATCH'].includes(r.method))) {
      const token = route.auth === 'panel' ? tokens.admin : allowedToken(route);
      const res = await api(app, token)[route.method.toLowerCase()](fill(route)).send(junk);
      if (res.status >= 500) failures.push(`${label(route)} -> ${res.status} ${res.body.message}`);
    }
    assert.deepEqual(failures, []);
  });
});
