/**
 * Starts and stops the whole shop for the end-to-end tests:
 *   1. the backend (stack/backend.js) on an in-memory MongoDB, seeded, with mail, Cloudinary and
 *      Razorpay replaced by stubs;
 *   2. a second backend with Shiprocket set up against a fake Shiprocket, on the same database
 *      (stack/backend.js, E2E_SHIPROCKET_MODE): shiprocket.spec.ts points the browser at it;
 *   3. the frontend: `next build` pointed at the first backend, then `next start`.
 *
 * Passwords for the seeded admin, staff and customer are generated per run and handed to the
 * tests through process.env; they are never written to disk or printed.
 *
 * Environment:
 *   E2E_API_PORT / E2E_WEB_PORT  ports to use (default 5055 / 3055, or a free port if taken)
 *
 * The frontend is built on every start: its pages are rendered on the server with the backend's
 * data, and each run seeds new records (new ids), so a build or a Next data cache left by an
 * earlier run would show records that no longer exist.
 *
 * Run by hand: export E2E_ADMIN_PASSWORD, E2E_STAFF_PASSWORD and E2E_CUSTOMER_PASSWORD, run
 * `node stack/stack.js` (it stays up until Ctrl-C), then run the tests with E2E_REUSE_STACK=1 and
 * the same three variables: they skip starting a stack of their own.
 */
const { spawn, spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const FRONTEND = path.join(ROOT, 'frontend');
const NEXT_BIN = path.join(FRONTEND, 'node_modules', 'next', 'dist', 'bin', 'next');
const LOG_DIR = path.join(__dirname, '..', 'test-results', 'stack-logs');
/** Written by `node stack/stack.js` for runs that reuse it (no passwords in it). */
const STATE_FILE = path.join(__dirname, '..', '.stack-state.json');

const portIsFree = (port) =>
  new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const pickPort = async (wanted) => ((await portIsFree(wanted)) ? wanted : freePort());

/** A password that satisfies the shop's rules (upper, lower, digit, symbol), new each run. */
const newPassword = () => `Aa1!${crypto.randomBytes(15).toString('base64url')}`;

const logStream = (name) => {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  return fs.createWriteStream(path.join(LOG_DIR, `${name}.log`));
};

const startBackend = (env, name = 'backend') =>
  new Promise((resolve, reject) => {
    const log = logStream(name);
    const child = spawn(process.execPath, [path.join(__dirname, 'backend.js')], {
      env,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    let buffered = '';
    let mongoUri = null;
    const timer = setTimeout(() => reject(new Error(`${name} did not start within 120 s (see test-results/stack-logs/${name}.log)`)), 120_000);
    child.stdout.on('data', (chunk) => {
      log.write(chunk);
      buffered += chunk.toString();
      const uriLine = buffered.split('\n').find((l) => l.startsWith('E2E_MONGO_URI '));
      if (uriLine) mongoUri = uriLine.slice('E2E_MONGO_URI '.length).trim();
      const line = buffered.split('\n').find((l) => l.startsWith('E2E_BACKEND_READY '));
      if (line) {
        clearTimeout(timer);
        buffered = '';
        resolve({ child, mongoUri, seeded: JSON.parse(line.slice('E2E_BACKEND_READY '.length)) });
      }
    });
    child.stderr.on('data', (chunk) => log.write(chunk));
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`${name} exited with code ${code} (see test-results/stack-logs/${name}.log)`));
    });
  });

const buildFrontend = (apiUrl) => {
  // Next keeps its data cache (cached API reads) across builds; this run's seed makes it wrong
  fs.rmSync(path.join(FRONTEND, '.next', 'cache', 'fetch-cache'), { recursive: true, force: true });
  const started = Date.now();
  const result = spawnSync(process.execPath, [NEXT_BIN, 'build'], {
    cwd: FRONTEND,
    // No Google client id: the suite checks the build without Google sign-in configured
    env: { ...process.env, NEXT_PUBLIC_API_URL: apiUrl, NEXT_PUBLIC_GOOGLE_CLIENT_ID: '', NEXT_TELEMETRY_DISABLED: '1', NODE_ENV: 'production' },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  fs.mkdirSync(LOG_DIR, { recursive: true });
  fs.writeFileSync(path.join(LOG_DIR, 'next-build.log'), `${result.stdout}\n${result.stderr}`);
  if (result.status !== 0) throw new Error('next build failed (see test-results/stack-logs/next-build.log)');
  process.stdout.write(`[e2e] next build took ${Math.round((Date.now() - started) / 1000)} s\n`);
};

const waitForHttp = async (url, ms) => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`${url} did not answer within ${ms / 1000} s`);
};

const startFrontend = async (port) => {
  const log = logStream('frontend');
  const child = spawn(process.execPath, [NEXT_BIN, 'start', '-p', String(port), '-H', '127.0.0.1'], {
    cwd: FRONTEND,
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1', NODE_ENV: 'production' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  return child;
};

/** Starts everything; returns the values tests need and a stop function. */
const startStack = async () => {
  const apiPort = Number(process.env.E2E_API_PORT) || (await pickPort(5055));
  const webPort = Number(process.env.E2E_WEB_PORT) || (await pickPort(3055));
  const mailboxPort = await freePort();
  const shiprocketPort = Number(process.env.E2E_SHIPROCKET_API_PORT) || (await pickPort(5056));
  // A dummy token for the fake Shiprocket's webhook, new each run (not a secret: nothing real)
  const shiprocketWebhookToken = `e2e-webhook-${crypto.randomBytes(18).toString('hex')}`;
  // localhost, not 127.0.0.1: the backend's CORS list and the cookies use that origin
  const baseUrl = `http://localhost:${webPort}`;
  const apiUrl = `http://localhost:${apiPort}/api`;
  const shiprocketApiUrl = `http://localhost:${shiprocketPort}/api`;

  const secrets = {
    E2E_ADMIN_PASSWORD: process.env.E2E_ADMIN_PASSWORD || newPassword(),
    E2E_STAFF_PASSWORD: process.env.E2E_STAFF_PASSWORD || newPassword(),
    E2E_CUSTOMER_PASSWORD: process.env.E2E_CUSTOMER_PASSWORD || newPassword(),
  };

  const backendEnv = { ...process.env, ...secrets, E2E_API_PORT: String(apiPort), E2E_BASE_URL: baseUrl, E2E_MAILBOX_PORT: String(mailboxPort) };
  const startedBackend = Date.now();
  const { child: backend, seeded, mongoUri } = await startBackend(backendEnv);
  process.stdout.write(`[e2e] backend ready on ${apiUrl} in ${Math.round((Date.now() - startedBackend) / 1000)} s\n`);

  let frontend;
  let shiprocketBackend;
  const stop = async () => {
    for (const child of [frontend, shiprocketBackend, backend]) {
      if (child && child.exitCode === null) {
        child.kill('SIGTERM');
        await new Promise((r) => {
          const t = setTimeout(() => {
            child.kill('SIGKILL');
            r();
          }, 5000);
          child.once('exit', () => {
            clearTimeout(t);
            r();
          });
        });
      }
    }
  };

  // However this process ends, its servers end with it
  process.once('exit', () => {
    for (const child of [frontend, shiprocketBackend, backend]) if (child && child.exitCode === null) child.kill('SIGKILL');
  });

  try {
    ({ child: shiprocketBackend } = await startBackend(
      {
        ...backendEnv,
        E2E_API_PORT: String(shiprocketPort),
        E2E_SHIPROCKET_MODE: '1',
        E2E_MONGO_URI: mongoUri,
        E2E_SHIPROCKET_WEBHOOK_TOKEN: shiprocketWebhookToken,
        E2E_MAILBOX_PORT: '',
      },
      'backend-shiprocket'
    ));
    process.stdout.write(`[e2e] Shiprocket backend ready on ${shiprocketApiUrl}\n`);
    buildFrontend(apiUrl);
    frontend = await startFrontend(webPort);
    await waitForHttp(`${baseUrl}/`, 60_000);
  } catch (error) {
    await stop();
    throw error;
  }
  process.stdout.write(`[e2e] frontend ready on ${baseUrl}\n`);

  return {
    env: {
      E2E_BASE_URL: baseUrl,
      E2E_API_URL: apiUrl,
      E2E_SHIPROCKET_API_URL: shiprocketApiUrl,
      E2E_SHIPROCKET_WEBHOOK_TOKEN: shiprocketWebhookToken,
      E2E_MAILBOX_URL: `http://127.0.0.1:${mailboxPort}/mail`,
      E2E_SEED: JSON.stringify(seeded),
      E2E_ADMIN_EMAIL: 'admin@shop.e2e.test',
      E2E_STAFF_EMAIL: 'staff@shop.e2e.test',
      E2E_CUSTOMER_EMAIL: 'asha@shop.e2e.test',
      ...secrets,
    },
    stop,
  };
};

module.exports = { startStack, STATE_FILE };

if (require.main === module) {
  startStack()
    .then(({ env, stop }) => {
      // For E2E_REUSE_STACK=1 runs: everything but the passwords, which stay in your shell's env
      const shared = Object.fromEntries(Object.entries(env).filter(([k]) => !k.endsWith('_PASSWORD')));
      fs.writeFileSync(STATE_FILE, JSON.stringify(shared));
      process.stdout.write(`[e2e] shop: ${env.E2E_BASE_URL}  api: ${env.E2E_API_URL}  admin: ${env.E2E_ADMIN_EMAIL}\n[e2e] Ctrl-C to stop\n`);
      const quit = () => stop().then(() => process.exit(0));
      process.on('SIGINT', quit);
      process.on('SIGTERM', quit);
    })
    .catch((error) => {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    });
}
