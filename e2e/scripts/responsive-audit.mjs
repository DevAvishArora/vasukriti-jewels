/**
 * Responsive audit of every storefront page, and of the overlays and checkout steps, at the ten
 * viewports the shop supports. For each page and viewport it reports:
 *   overflow   the page scrolls sideways, with the elements that stick out
 *   tap        touch viewports only: controls smaller than 44 px (links inside running text excepted)
 *   text       visible text under 12 px
 *   images     photos drawn stretched (object-fit: fill at another aspect ratio)
 *   covered    the fixed bottom bar covers the end of the page
 * With --shots it also saves a screenshot of each to .impeccable/qa/responsive/<viewport>/.
 *
 * Needs a running stack (`node stack/stack.js`):
 *   node scripts/responsive-audit.mjs [--shots] [--full] [--only=320x568,1920x1080] [--route=home,shop]
 * Writes test-results/responsive-audit.json and prints a summary.
 */
import { chromium, devices } from '@playwright/test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const state = JSON.parse(fs.readFileSync(path.join(here, '..', '.stack-state.json'), 'utf8'));
const BASE = state.E2E_BASE_URL;
const API = state.E2E_API_URL;
const args = process.argv.slice(2);
const SHOTS = args.includes('--shots');
const FULL = args.includes('--full');
const only = args.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const routeFilter = args.find((a) => a.startsWith('--route='))?.slice(8).split(',');
const SHOT_DIR = path.join(here, '..', '..', '.impeccable', 'qa', 'responsive');

const VIEWPORTS = [
  { name: '320x568', width: 320, height: 568, touch: true },
  { name: '360x740', width: 360, height: 740, touch: true },
  { name: '390x844', width: 390, height: 844, touch: true },
  { name: '414x896', width: 414, height: 896, touch: true },
  // The owner's Galaxy S26 Ultra (CSS viewport about 412x915) and the widest common phone
  { name: '412x915', width: 412, height: 915, touch: true },
  { name: '430x932', width: 430, height: 932, touch: true },
  { name: '844x390', width: 844, height: 390, touch: true },
  { name: '768x1024', width: 768, height: 1024, touch: true },
  { name: '1024x768', width: 1024, height: 768, touch: true },
  { name: '1280x800', width: 1280, height: 800, touch: false },
  { name: '1440x900', width: 1440, height: 900, touch: false },
  { name: '1920x1080', width: 1920, height: 1080, touch: false },
].filter((v) => !only || only.includes(v.name));

const ip = () => `10.${crypto.randomInt(1, 255)}.${crypto.randomInt(0, 255)}.${crypto.randomInt(1, 255)}`;
async function api(method, p, body, token) {
  const res = await fetch(`${API}${p}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}

// A customer of its own with an order, an address and a wishlist entry
const password = `Aa1!${crypto.randomBytes(12).toString('base64url')}`;
const email = `audit.${Date.now()}@shop.e2e.test`;
const reg = await api('POST', '/auth/register', { fullName: 'Audit Shopper', email, password });
const session = reg.data;
const products = (await api('GET', '/products?limit=50')).data.products;
const inStock = products.find((p) => p.stock > 3);
const soldOut = products.find((p) => p.stock === 0);
const address = { fullName: 'Audit Shopper', phone: '9876501234', addressLine1: '14 Lotus Street', city: 'Jaipur', state: 'Rajasthan', pincode: '302001' };
await api('POST', '/addresses', { ...address, isDefault: true }, session.token);
const order = (await api('POST', '/orders', { items: [{ product: inStock._id, quantity: 1 }], paymentMethod: 'cod', shippingAddress: address }, session.token)).data?.order;
const wishlist = JSON.stringify({ state: { items: [inStock, soldOut] }, version: 0 });
const cart = JSON.stringify({ state: { items: [{ product: inStock, quantity: 2, price: inStock.finalPrice ?? inStock.price }], couponCode: null }, version: 0 });

const open = (label) => async (page) => {
  await page.locator(`header button[aria-label^="${label}"]:visible`).first().click();
  await page.locator('[role="dialog"]').first().waitFor();
  await page.waitForTimeout(400);
};

/** [name, path, { auth, cart, act }] */
const ROUTES = [
  ['home', '/'],
  ['shop', '/shop'],
  ['shop-filtered', '/shop?category=earrings&minPrice=0&maxPrice=1000&sort=price'],
  ['category-empty', '/shop?category=gift-sets'],
  ['product', `/products/${inStock.slug}`],
  ['product-soldout', `/products/${soldOut.slug}`],
  ['product-3d', `/products/${inStock.slug}`, { act: async (page) => {
    const b = page.getByRole('button', { name: /3D/i }).first();
    if (await b.isVisible().catch(() => false)) { await b.click(); await page.waitForTimeout(1500); }
  } }],
  ['product-fullscreen', `/products/${inStock.slug}`, { act: async (page) => {
    const b = page.getByRole('button', { name: /full ?screen|zoom|enlarge/i }).first();
    if (await b.isVisible().catch(() => false)) { await b.click(); await page.waitForTimeout(600); }
  } }],
  ['bag-drawer', '/about', { cart: true, act: open('Bag') }],
  ['search-dialog', '/about', { act: async (page) => {
    await page.locator('header button[aria-label="Search"]:visible, header button:has-text("Search"):visible').first().click();
    await page.locator('[role="dialog"] input').first().fill('bangle');
    await page.waitForTimeout(1200);
  } }],
  ['phone-menu', '/about', { touchOnly: true, act: async (page) => {
    const b = page.getByRole('button', { name: 'Open menu' });
    if (await b.isVisible()) { await b.click(); await page.waitForTimeout(500); }
  } }],
  ['cart', '/cart', { cart: true }],
  ['cart-empty', '/cart'],
  ['checkout-address', '/checkout', { auth: true, cart: true }],
  ['checkout-new-address', '/checkout', { auth: true, cart: true, act: async (page) => {
    const b = page.getByRole('button', { name: /new address|add address/i }).first();
    if (await b.isVisible().catch(() => false)) { await b.click(); await page.waitForTimeout(300); }
  } }],
  ['checkout-payment', '/checkout', { auth: true, cart: true, act: async (page) => {
    await page.getByRole('button', { name: 'Continue to Payment' }).click();
    await page.waitForTimeout(400);
  } }],
  ['checkout-review', '/checkout', { auth: true, cart: true, act: async (page) => {
    await page.getByRole('button', { name: 'Continue to Payment' }).click();
    await page.locator('label[for="cod"]').click();
    await page.getByRole('button', { name: 'Review Order' }).click();
    await page.waitForTimeout(400);
  } }],
  ['thank-you', `/thank-you?orderId=${order?._id}&orderNumber=${order?.orderNumber}`, { auth: true }],
  ['account', '/account', { auth: true }],
  ['orders', '/account/orders', { auth: true }],
  ['order-detail', `/orders/${order?._id}`, { auth: true }],
  ['addresses', '/account/addresses', { auth: true }],
  ['wishlist', '/account/wishlist', { auth: true }],
  ['profile', '/account/profile', { auth: true }],
  ['password', '/account/password', { auth: true }],
  ['login', '/login'],
  ['register', '/register'],
  ['forgot', '/forgot-password'],
  ['reset', '/reset-password?token=abc'],
  ['verify', '/verify-email?token=abc'],
  ['about', '/about'],
  ['contact', '/contact'],
  ['faq', '/faq'],
  ['policy-shipping', '/policies/shipping'],
  ['policy-returns', '/policies/returns'],
  ['policy-privacy', '/policies/privacy'],
  ['policy-terms', '/policies/terms'],
  ['search', '/search?q=bangle'],
  ['search-none', '/search?q=zzqx%26%3C%3E'],
  ['not-found', '/no-such-page'],
].filter(([name]) => !routeFilter || routeFilter.includes(name));

/** Runs in the page: the audit's checks. */
function audit({ touch, width }) {
  // The screen's width: a phone zooms a too-wide page out, widening the page's own viewport
  const vw = width;
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.01;
  };
  const clipped = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (/(hidden|auto|scroll|clip)/.test(cs.overflowX)) return true;
      if (cs.position === 'fixed') return false;
    }
    return false;
  };
  const describe = (el) => {
    const cls = typeof el.className === 'string' ? el.className.split(/\s+/).slice(0, 3).join('.') : '';
    const text = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('alt') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}${text ? ` "${text}"` : ''}`;
  };
  const out = { overflow: null, sticking: [], tap: [], text: [], images: [], covered: null };
  const sw = document.documentElement.scrollWidth;
  if (sw > vw + 1) out.overflow = sw - vw;
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (r.width && (r.right > vw + 1 || r.left < -1) && visible(el) && !clipped(el)) {
      const cs = getComputedStyle(el);
      if (cs.position === 'fixed' && (r.left >= vw || r.right <= 0)) continue; // parked off-screen
      out.sticking.push(`${describe(el)} [${Math.round(r.left)}..${Math.round(r.right)}]`);
    }
  }
  out.sticking = [...new Set(out.sticking)].slice(0, 8);
  out.coarse = matchMedia('(pointer: coarse)').matches;
  if (touch) {
    for (const el of document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, [role="button"], [role="tab"], [role="slider"], [role="checkbox"], [role="radio"], summary')) {
      if (!visible(el) || el.closest('.sr-only')) continue;
      if (el.matches('.sr-only, .sr-only *')) continue;
      const r = el.getBoundingClientRect();
      if (r.width >= 44 && r.height >= 44) continue;
      const cs = getComputedStyle(el);
      // A link inside running text is exempt (WCAG 2.5.8 inline exception)
      if (cs.display === 'inline' && el.closest('p, li p, td')) continue;
      // A checkbox or radio whose label is the target
      if ((el.type === 'checkbox' || el.type === 'radio' || /^(checkbox|radio)$/.test(el.getAttribute('role') ?? '')) && el.labels?.length) {
        const lr = el.labels[0].getBoundingClientRect();
        if (lr.height >= 44 || lr.width * lr.height >= 44 * 44) continue;
      }
      if (el.tagName === 'INPUT' && cs.opacity === '0') continue;
      // A target grown by an absolutely placed ::before (the price slider's thumbs)
      const before = getComputedStyle(el, '::before');
      if (before.content !== 'none' && before.position === 'absolute' && parseFloat(before.top) < 0) {
        const grow = -2 * parseFloat(before.top);
        if (r.width + grow >= 44 && r.height + grow >= 44) continue;
      }
      out.tap.push(`${describe(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    out.tap = [...new Set(out.tap)];
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.textContent.trim()) continue;
    const el = node.parentElement;
    if (!el || seen.has(el) || el.closest('[aria-hidden="true"], .sr-only, script, style, noscript')) continue;
    seen.add(el);
    if (!visible(el)) continue;
    const size = parseFloat(getComputedStyle(el).fontSize);
    if (size < 12) out.text.push(`${describe(el)} ${size}px`);
  }
  out.text = [...new Set(out.text)];
  for (const img of document.querySelectorAll('img')) {
    if (!visible(img) || !img.naturalWidth) continue;
    const cs = getComputedStyle(img);
    if (cs.objectFit !== 'fill') continue;
    const r = img.getBoundingClientRect();
    const drawn = r.width / r.height;
    const natural = img.naturalWidth / img.naturalHeight;
    if (Math.abs(drawn - natural) / natural > 0.04) out.images.push(`${describe(img)} drawn ${drawn.toFixed(2)} vs ${natural.toFixed(2)}`);
  }
  return out;
}

/** Runs in the page at the bottom: does a fixed bar cover the last of the content? */
function coveredAtBottom() {
  const vh = window.innerHeight;
  const bars = [...document.querySelectorAll('body *')].filter((el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return cs.position === 'fixed' && r.height > 0 && r.height < vh / 3 && r.bottom >= vh - 2 && r.width > window.innerWidth * 0.6 && cs.visibility !== 'hidden' && cs.display !== 'none';
  });
  if (!bars.length) return null;
  const top = Math.min(...bars.map((b) => b.getBoundingClientRect().top));
  // The last visible text or control in the document flow
  const all = [...document.querySelectorAll('footer a, footer p, footer span, main a, main button, main p')].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.height > 0 && getComputedStyle(el).position !== 'fixed' && !bars.some((b) => b.contains(el));
  });
  const last = all.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0];
  if (!last) return null;
  const lb = last.getBoundingClientRect().bottom;
  return lb > top + 1 ? `${(last.innerText || '').trim().slice(0, 30)} ends at ${Math.round(lb)}, bar starts ${Math.round(top)}` : null;
}

const browser = await chromium.launch();
const report = [];
for (const vp of VIEWPORTS) {
  const base = vp.touch && vp.width < 1024 ? devices['Pixel 7'] : devices['Desktop Chrome'];
  const ctxOpts = { ...base, viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, isMobile: vp.touch && vp.width < 1024, reducedMotion: 'reduce' };
  for (const [name, route, opts = {}] of ROUTES) {
    if (opts.touchOnly && !vp.touch) continue;
    const context = await browser.newContext(ctxOpts);
    await context.route(/onrender\.com|vasukriti\.store|checkout\.razorpay\.com/, (r) => r.abort());
    await context.addInitScript(([s, c, wantCart, w]) => {
      if (sessionStorage.getItem('audit-init')) return;
      sessionStorage.setItem('audit-init', '1');
      if (s) {
        const st = JSON.parse(s);
        localStorage.setItem('token', st.token);
        localStorage.setItem('refreshToken', st.refreshToken);
        localStorage.setItem('auth-storage', JSON.stringify({ state: { user: st.user, token: st.token, refreshToken: st.refreshToken, isAuthenticated: true }, version: 0 }));
      }
      if (wantCart) localStorage.setItem('cart-storage', c);
      localStorage.setItem('wishlist-storage', w);
    }, [opts.auth ? JSON.stringify(session) : null, cart, !!opts.cart, wishlist]);
    const page = await context.newPage();
    const entry = { viewport: vp.name, page: name };
    try {
      await page.goto(`${BASE}${route}`, { waitUntil: 'load', timeout: 45_000 });
      await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(300);
      if (opts.act) await opts.act(page);
      Object.assign(entry, await page.evaluate(audit, { touch: vp.touch, width: vp.width }));
      if (SHOTS) {
        fs.mkdirSync(path.join(SHOT_DIR, vp.name), { recursive: true });
        await page.screenshot({ path: path.join(SHOT_DIR, vp.name, `${name}.png`), fullPage: FULL && !opts.act });
      }
      if (!opts.act) {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForTimeout(250);
        entry.covered = await page.evaluate(coveredAtBottom);
      }
    } catch (error) {
      entry.error = error.message.split('\n')[0];
    }
    report.push(entry);
    await context.close();
  }
}
await browser.close();
fs.mkdirSync(path.join(here, '..', 'test-results'), { recursive: true });
fs.writeFileSync(path.join(here, '..', 'test-results', 'responsive-audit.json'), JSON.stringify(report, null, 2));
const bad = report.filter((r) => r.error || r.overflow || r.covered || r.images?.length);
console.log(`pages x viewports: ${report.length}; overflow: ${report.filter((r) => r.overflow).length}; covered: ${report.filter((r) => r.covered).length}; stretched images: ${report.filter((r) => r.images?.length).length}; errors: ${report.filter((r) => r.error).length}`);
for (const r of bad) console.log(`${r.viewport} ${r.page}: ${r.error ?? ''} ${r.overflow ? `overflow ${r.overflow}px ${r.sticking.join(' | ')}` : ''} ${r.covered ? `covered: ${r.covered}` : ''} ${r.images?.length ? r.images.join(' | ') : ''}`);
const tapCount = new Map();
const textCount = new Map();
for (const r of report) {
  for (const t of r.tap ?? []) tapCount.set(`${r.page}: ${t.replace(/ \d+x\d+$/, '')}`, (tapCount.get(`${r.page}: ${t.replace(/ \d+x\d+$/, '')}`) ?? 0) + 1);
  for (const t of r.text ?? []) textCount.set(`${r.page}: ${t}`, (textCount.get(`${r.page}: ${t}`) ?? 0) + 1);
}
console.log(`\nsmall tap targets (distinct): ${tapCount.size}; small text (distinct): ${textCount.size}`);
