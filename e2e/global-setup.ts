import type { FullConfig } from '@playwright/test';
import fs from 'node:fs';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { startStack, STATE_FILE } = require('./stack/stack.js');

/**
 * Starts the backend (in-memory MongoDB, seeded) and the built frontend once for the whole run.
 * The values tests need, the per-run passwords included, go to the workers through process.env.
 * The returned function is Playwright's global teardown: it stops both servers.
 *
 * E2E_REUSE_STACK=1 uses a stack already started with `node stack/stack.js` (see that file).
 */
export default async function globalSetup(_config: FullConfig) {
  if (process.env.E2E_REUSE_STACK === '1') {
    Object.assign(process.env, JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')));
    for (const key of ['E2E_ADMIN_PASSWORD', 'E2E_STAFF_PASSWORD', 'E2E_CUSTOMER_PASSWORD']) {
      if (!process.env[key]) throw new Error(`E2E_REUSE_STACK=1 needs ${key}, the one the running stack was started with`);
    }
    return undefined;
  }
  const { env, stop } = await startStack();
  Object.assign(process.env, env);
  return async () => {
    await stop();
  };
}
