/**
 * Lists every API route the app serves, read from the live Express router stacks, with the
 * auth level its middleware gives it. The mount paths come from the app.use('/api/...') lines
 * in src/app.js, so a new route file or route is picked up without editing this list.
 *
 * Auth levels: 'public', 'optional' (optionalAuth), 'user' (protect), 'panel' (protect + admin:
 * admin or staff), 'admin' (protect + adminOnly: admin only).
 */
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '../../src');

/** [{ mount, file }] from app.use('/api/x', require('./routes/y')) in app.js */
const mounts = () => {
  const appSource = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
  const re = /app\.use\(\s*'([^']+)'\s*,\s*require\('\.\/routes\/([^']+)'\)\s*\)/g;
  return [...appSource.matchAll(re)].map(([, mount, file]) => ({ mount, file: `${file.replace(/\.js$/, '')}.js` }));
};

const levelOf = (names) => {
  if (names.includes('adminOnly')) return 'admin';
  if (names.includes('admin')) return 'panel';
  if (names.includes('protect')) return 'user';
  if (names.includes('optionalAuth')) return 'optional';
  return 'public';
};

const AUTH_NAMES = new Set(['protect', 'admin', 'adminOnly', 'optionalAuth']);

/** Every route as { method, path, auth, file }, in mount and declaration order. */
const listRoutes = () => {
  const routes = [];
  for (const { mount, file } of mounts()) {
    // eslint-disable-next-line global-require, import/no-dynamic-require
    const router = require(path.join(SRC, 'routes', file));
    const routerLevel = [];
    for (const layer of router.stack) {
      if (!layer.route) {
        if (AUTH_NAMES.has(layer.name)) routerLevel.push(layer.name);
        continue;
      }
      const routePath = layer.route.path === '/' ? '' : layer.route.path;
      for (const method of Object.keys(layer.route.methods)) {
        const own = layer.route.stack.filter((s) => s.method === method || s.method === undefined).map((s) => s.name);
        routes.push({
          method: method.toUpperCase(),
          path: `${mount}${routePath}`,
          auth: levelOf([...routerLevel, ...own]),
          file: `src/routes/${file}`,
        });
      }
    }
  }
  return routes;
};

module.exports = { listRoutes, mounts };
