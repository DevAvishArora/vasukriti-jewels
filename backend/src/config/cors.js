/**
 * Which browser origins may call the API.
 *
 * The shop's own sites, local development, and Vercel deployments whose name contains
 * "vasukriti" (this project's production and preview URLs). Other *.vercel.app sites, which anyone
 * can create, are refused. A stranger could still name a Vercel project "x-vasukriti"; that is
 * acceptable only because of the next paragraph. FRONTEND_URL and CORS_ORIGINS (a
 * comma-separated list) add more.
 *
 * Sign-in uses Bearer tokens, not cookies, so a refused origin could not act as a shopper anyway;
 * the allow-list keeps other sites from reading API answers in a visitor's browser.
 */
const FIXED_ORIGINS = [
  'http://localhost:3000',
  'http://localhost:3002',
  'https://vasukriti.store',
  'https://www.vasukriti.store',
  'https://staging.vasukriti.store',
  'https://dev.vasukriti.store',
  'https://vasukriti.vercel.app',
];

// vasukriti.vercel.app, vasukriti-jewels.vercel.app, vasukritijewels.vercel.app,
// staging-vasukriti.vercel.app, vasukriti-git-<branch>-<team>.vercel.app...
const VERCEL_PROJECT = /^https:\/\/(?:[a-z0-9-]+-)?vasukriti[a-z0-9-]*\.vercel\.app$/;
const SHOP_SUBDOMAIN = /^https:\/\/[a-z0-9-]+\.vasukriti\.store$/;

const configuredOrigins = (env = process.env) =>
  [env.FRONTEND_URL, ...(env.CORS_ORIGINS || '').split(',')]
    .map((value) => (value || '').trim().replace(/\/+$/, ''))
    .filter(Boolean);

/** True when a browser at `origin` may call the API. */
const isAllowedOrigin = (origin, env = process.env) => {
  if (typeof origin !== 'string') return false;
  return (
    FIXED_ORIGINS.includes(origin) ||
    configuredOrigins(env).includes(origin) ||
    VERCEL_PROJECT.test(origin) ||
    SHOP_SUBDOMAIN.test(origin)
  );
};

module.exports = { isAllowedOrigin };
