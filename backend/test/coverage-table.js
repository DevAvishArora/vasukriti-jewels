/**
 * Prints the route coverage table for test/README.md:
 *   node test/coverage-table.js > /tmp/table.md
 *
 * Routes come from the live router (helpers/routes.js). Each test file is split into its it()
 * blocks, and every request a block makes (`.get('/api/...')`, `.put(\`/api/x/${id}\`)` ...)
 * is matched to the first route with that method and path, as Express would. Each request is a
 * success or a failure check by the first HTTP status asserted within the next few lines (2xx or
 * 4xx); a request with no status nearby is a setup step that uses the response, so a success.
 * routes-auth-matrix.test.js exercises every route through the live route list, so it is in the
 * failure column of every route.
 * Requests built from variables the regex cannot see are listed in EXTRA below.
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'coverage-table';
process.env.RAZORPAY_KEY_ID = 'rzp_test_dummykey';
process.env.RAZORPAY_KEY_SECRET = 'dummy';
process.env.LOG_LEVEL = 'error';

const fs = require('node:fs');
const path = require('node:path');

require('../src/app');
const { listRoutes } = require('./helpers/routes');

const TEST_DIR = __dirname;

/** Requests whose URL is built at run time, per test file and test name fragment. */
const EXTRA = [
  // guest-checkout.test.js reaches the guest routes through placeGuest(), view() and verify()
  { file: 'guest-checkout.test.js', test: 'charges the database price, never a price sent by the client', method: 'POST', url: '/api/guest/orders' },
  { file: 'guest-checkout.test.js', test: 'holds at most 3 open orders per email', method: 'POST', url: '/api/guest/orders', kind: 'failure' },
  { file: 'guest-checkout.test.js', test: 'opens the order only with its id AND its token', method: 'POST', url: '/api/guest/orders/view' },
  { file: 'guest-checkout.test.js', test: 'a link stops working once it expires', method: 'POST', url: '/api/guest/orders/view', kind: 'failure' },
  { file: 'guest-checkout.test.js', test: 'emails a new working link when the email and order number match', method: 'POST', url: '/api/guest/orders/find' },
  { file: 'guest-checkout.test.js', test: 'marks a guest order paid on a valid signature', method: 'POST', url: '/api/guest/payment/verify' },
  { file: 'guest-checkout.test.js', test: "refuses a forged signature, another Razorpay order", method: 'POST', url: '/api/guest/payment/verify', kind: 'failure' },
  // shiprocket.test.js reaches the tracking webhook through webhook()
  { file: 'shiprocket.test.js', test: 'moves the order picked up → shipped → out for delivery → delivered', method: 'POST', url: '/api/shipping/webhook' },
  { file: 'shiprocket.test.js', test: 'is idempotent and ignores an older update arriving after a newer one', method: 'POST', url: '/api/shipping/webhook' },
  { file: 'shiprocket.test.js', test: 'answers 200 to an unknown AWB', method: 'POST', url: '/api/shipping/webhook' },
  { file: 'shiprocket.test.js', test: 'the webhook answers 404 while no token is set', method: 'POST', url: '/api/shipping/webhook', kind: 'failure' },
  // signup() in routes-auth.test.js posts to /api/auth/register
  { file: 'routes-auth.test.js', test: 'registers an unverified customer with tokens, then logs in and reads /me', method: 'POST', url: '/api/auth/register' },
  { file: 'routes-auth.test.js', test: 'refuses a duplicate email, a short password, a missing name and a bad phone with 400', method: 'POST', url: '/api/auth/register', kind: 'failure' },
  ...['dashboard', 'revenue', 'sales-by-category', 'customer-insights', 'product-performance'].map((r) => ({
    file: 'routes-admin-reports.test.js',
    test: 'analytics',
    method: 'GET',
    url: `/api/analytics/${r}`,
  })),
  ...['dashboard', 'revenue', 'sales-by-category', 'customer-insights', 'product-performance'].map((r) => ({
    file: 'routes-admin-reports.test.js',
    test: 'never answers 500 to an unreadable period or grouping',
    method: 'GET',
    url: `/api/analytics/${r}`,
    kind: 'failure',
  })),
  // sendWebhook() in payments.test.js posts to /api/payment/webhook
  { file: 'payments.test.js', test: 'marks the order paid once from a correctly signed payment.captured', method: 'POST', url: '/api/payment/webhook' },
  { file: 'payments.test.js', test: 'refuses a bad signature and ignores an amount that does not match', method: 'POST', url: '/api/payment/webhook', kind: 'failure' },
  { file: 'payments.test.js', test: 'does not re-mark a refunded order paid, and flags a cancelled order for refund', method: 'POST', url: '/api/payment/webhook', kind: 'failure' },
  // The drafts tests assert on the content returned, not on a status
  ...['promotional-bar/active', 'hero/active', 'faq/active', 'static/about-hero'].flatMap((r) => [
    { file: 'routes-cms.test.js', test: 'a shopper asking for ?preview=true gets only published content', method: 'GET', url: `/api/cms/${r}`, kind: 'failure' },
  ]),
  ...['featured', 'new-arrivals', 'best-sellers'].map((r) => ({
    file: 'routes-catalogue.test.js',
    test: 'lists, finds by slug',
    method: 'GET',
    url: `/api/products/${r}`,
  })),
];

const routes = listRoutes().map((route) => ({
  ...route,
  re: new RegExp(`^${route.path.replace(/:\w+/g, '[^/]+').replace(/\*\w+/g, '.+')}$`),
  success: new Set(),
  failure: new Set(),
}));

const matchRoute = (method, url) => routes.find((r) => r.method === method && r.re.test(url));

const blocksOf = (source) => {
  const re = /\n\s*it\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g;
  const starts = [...source.matchAll(re)];
  return starts.map((m, i) => {
    const body = source.slice(m.index, starts[i + 1]?.index ?? source.length);
    // A block also ends where the next describe() starts (its helpers are not this test's)
    const describeAt = body.search(/\ndescribe\(/);
    return { name: m[2].replace(/\\'/g, "'"), body: describeAt === -1 ? body : body.slice(0, describeAt) };
  });
};

const record = (route, file, name, kind) => {
  route[kind].add(`${file.replace('.test.js', '')}: ${name}`);
};

/** 'failure' when the first status asserted after the request is 4xx or 5xx, else 'success'. */
const kindOf = (body, index) => {
  // Up to five lines, and never past the next request in the test
  const rest = body.slice(index + 1);
  const next = rest.search(/\.(get|post|put|patch|delete)\(\s*['"`]\/(api|health)/);
  const window = (next === -1 ? rest : rest.slice(0, next)).split('\n').slice(0, 5).join('\n');
  const status = window.match(/status,\s*(\d{3})|\[(\d{3}),\s*\d{3}\]\.includes|status,\s*\d{3}\s*,/);
  const code = Number(status?.[1] || status?.[2] || 200);
  return code >= 400 ? 'failure' : 'success';
};

for (const file of fs.readdirSync(TEST_DIR).filter((f) => f.endsWith('.test.js')).sort()) {
  const source = fs.readFileSync(path.join(TEST_DIR, file), 'utf8');
  for (const { name, body } of blocksOf(source)) {
    const calls = body.matchAll(/\.(get|post|put|patch|delete)\(\s*(['"`])(\/(?:api\/|health)[^'"`]*)\2/g);
    for (const call of calls) {
      const [, method, , rawUrl] = call;
      const url = rawUrl.replace(/\$\{[^}]+\}/g, 'X').split('?')[0];
      const route = matchRoute(method.toUpperCase(), url);
      if (route) record(route, file, name, kindOf(body, call.index));
    }
  }
}
for (const extra of EXTRA) {
  const route = matchRoute(extra.method, extra.url);
  if (route) record(route, extra.file, extra.test, extra.kind || 'success');
}

const MATRIX = 'routes-auth-matrix (401/403 by role, bad and missing ids, empty and wrong-shaped bodies)';
for (const route of routes) route.failure.add(MATRIX);

const cell = (set) => [...set].filter((t) => t !== MATRIX).join('<br>') || '';
const lines = [
  '| # | Method | Path | Auth | Success tests | Failure tests (plus routes-auth-matrix) |',
  '|---|---|---|---|---|---|',
  ...routes.map((r, i) =>
    `| ${i + 1} | ${r.method} | \`${r.path}\` | ${r.auth} | ${cell(r.success) || '**none**'} | ${cell(r.failure) || 'matrix only'} |`
  ),
];

const withSuccess = routes.filter((r) => r.success.size).length;
const withOwnFailure = routes.filter((r) => r.failure.size > 1).length;
lines.push(
  '',
  `Routes: ${routes.length}. With a success test: ${withSuccess}. With a failure test of their own ` +
    `(besides the matrix): ${withOwnFailure}. Every route is in the matrix.`
);
const missing = routes.filter((r) => !r.success.size).map((r) => `${r.method} ${r.path}`);
if (missing.length) lines.push('', `No success test: ${missing.join(', ')}`);

process.stdout.write(`${lines.join('\n')}\n`);
