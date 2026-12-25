/**
 * Measures how fast the storefront's overlays open: the bag drawer, the phone menu and the search
 * dialog. For each it times, from the tap (pointerdown) in the page's own clock:
 *   shown    the panel is on screen (any of it, opacity above 0)
 *   open     the panel is fully on screen and opaque (its open animation has finished)
 *   content  the bag's first item is fully visible (bag only)
 * on the first opening after a page load and on a later one, as a desktop and as a mid-range
 * phone (Pixel 7, CPU slowed 4x, Slow 4G: 150 ms RTT, 1.6 Mbps down).
 *
 * Needs a running stack: `node stack/stack.js` (it writes .stack-state.json), then
 *   [ONLY=phone:bag,desktop:search] node scripts/measure-overlays.mjs [runs=3] [delayAfterLoadMs=2500]
 * Prints a table of medians and writes the raw numbers to test-results/overlay-timings.json.
 */
import { chromium, devices } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
// STACK_STATE points at another checkout's stack (to measure a baseline build)
const state = JSON.parse(fs.readFileSync(process.env.STACK_STATE ?? path.join(here, '..', '.stack-state.json'), 'utf8'));
const BASE = state.E2E_BASE_URL;
const API = state.E2E_API_URL;
const RUNS = Number(process.argv[2] ?? 3);
const DELAY = Number(process.argv[3] ?? 2500);

const SLOW_4G = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 };

async function cartItems() {
  const items = [];
  for (const sku of ['BR-CL', 'ER-DF']) {
    const list = await (await fetch(`${API}/products?search=${encodeURIComponent(sku === 'BR-CL' ? 'Charm Link' : 'Daisy Flower')}&limit=1`)).json();
    const product = list.data.products[0];
    items.push({ product, quantity: 1, price: product.finalPrice ?? product.price });
  }
  return items;
}

/**
 * Runs in the page, started before the tap: watches every animation frame, and returns the
 * overlay's milestones in ms after the tap (window.__tapAt, set by a capture listener). Started
 * before the tap so a frame painted at once is seen even if the main thread is busy afterwards.
 * `mounted` is when the overlay entered the DOM (a mutation observer, not frame bound).
 */
function watch({ selector, itemSelector }) {
  window.__tapAt = null;
  return new Promise((resolve) => {
    const out = { mounted: null, shown: null, open: null, content: itemSelector ? null : 0, longTasks: [] };
    const observer = new MutationObserver(() => {
      if (out.mounted === null && window.__tapAt !== null && document.querySelector(selector)) out.mounted = performance.now() - window.__tapAt;
    });
    observer.observe(document.body, { childList: true, subtree: true });
    window.__watching = true;
    const tick = () => {
      const now = performance.now();
      const t0 = window.__tapAt;
      const el = t0 === null ? null : [...document.querySelectorAll(selector)].find((e) => e.getBoundingClientRect().width > 0);
      if (el) {
        const r = el.getBoundingClientRect();
        const opacity = Number(getComputedStyle(el).opacity);
        const onScreen = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
        const area = Math.min(r.width, innerWidth) * Math.min(r.height, innerHeight);
        if (out.shown === null && onScreen > 0 && opacity > 0.01) out.shown = now - t0;
        const running = el.getAnimations().some((a) => a.playState === 'running');
        if (out.open === null && onScreen >= area * 0.99 && opacity >= 0.99 && !running) out.open = now - t0;
        if (itemSelector && out.content === null) {
          const item = el.querySelector(itemSelector);
          if (item) {
            const ir = item.getBoundingClientRect();
            const io = Number(getComputedStyle(item).opacity);
            if (io >= 0.99 && ir.left >= r.left - 1 && ir.right <= innerWidth + 1 && ir.width > 0) out.content = now - t0;
          }
        }
      }
      const done = out.shown !== null && out.open !== null && out.content !== null;
      if (done || (t0 !== null && now - t0 > 15000)) {
        observer.disconnect();
        window.__watching = false;
        out.longTasks = (window.__lt || []).filter((e) => e.startTime >= t0 - 5).map((e) => [Math.round(e.startTime - t0), Math.round(e.duration)]);
        resolve(out);
      } else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

const OVERLAYS = {
  bag: { button: (page) => page.locator('header button[aria-label^="Bag"]:visible').first(), selector: '[role="dialog"]', itemSelector: 'li' },
  menu: { phoneOnly: true, button: (page) => page.getByRole('button', { name: 'Open menu' }), selector: '[role="dialog"]' },
  search: { button: (page) => page.locator('header button:visible', { hasText: /Search/ }).or(page.locator('header button[aria-label="Search"]:visible')).first(), selector: '[role="dialog"]' },
};

async function measureOnce(browser, profile, overlayName, items) {
  const overlay = OVERLAYS[overlayName];
  const context = await browser.newContext(profile.context);
  await context.route(/onrender\.com|vasukriti\.store|checkout\.razorpay\.com/, (r) => r.abort());
  await context.addInitScript((cart) => {
    if (!sessionStorage.getItem('m-cart')) {
      sessionStorage.setItem('m-cart', '1');
      localStorage.setItem('cart-storage', cart);
    }
    document.addEventListener('pointerdown', () => (window.__tapAt = performance.now()), true);
    window.__lt = [];
    try {
      new PerformanceObserver((list) => window.__lt.push(...list.getEntries())).observe({ type: 'longtask', buffered: true });
    } catch {}
  }, JSON.stringify({ state: { items, couponCode: null }, version: 0 }));
  const page = await context.newPage();
  if (profile.throttle) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', SLOW_4G);
  }
  await page.goto(`${BASE}/about`, { waitUntil: 'load', timeout: 90_000 });
  await page.waitForTimeout(DELAY);
  const results = [];
  for (const which of ['first', 'later']) {
    const watching = page.evaluate(watch, { selector: overlay.selector, itemSelector: overlayName === 'bag' ? overlay.itemSelector : null });
    await page.waitForFunction(() => window.__watching === true);
    await overlay.button(page).click();
    const t = await watching;
    results.push({ which, ...t });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1200);
  }
  await context.close();
  return results;
}

const median = (xs) => {
  const v = xs.filter((x) => x !== null).sort((a, b) => a - b);
  return v.length ? Math.round(v[Math.floor(v.length / 2)]) : null;
};

const PROFILES = [
  { name: 'desktop', context: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } }, throttle: false },
  { name: 'phone 4x+Slow4G', context: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } }, throttle: true },
];

const browser = await chromium.launch();
const items = await cartItems();
const raw = [];
const rows = [];
for (const profile of PROFILES) {
  for (const name of Object.keys(OVERLAYS)) {
    if (OVERLAYS[name].phoneOnly && profile.name === 'desktop') continue;
    // ONLY=phone:bag (profile prefix and overlay) measures one combination
    if (process.env.ONLY && !process.env.ONLY.split(',').some((o) => profile.name.startsWith(o.split(':')[0]) && name === o.split(':')[1])) continue;
    const runs = [];
    for (let i = 0; i < RUNS; i++) runs.push(await measureOnce(browser, profile, name, items));
    raw.push({ profile: profile.name, overlay: name, runs });
    for (const which of ['first', 'later']) {
      const picked = runs.map((r) => r.find((x) => x.which === which));
      rows.push({
        profile: profile.name,
        overlay: name,
        open: which,
        shown: median(picked.map((p) => p.shown)),
        fullyOpen: median(picked.map((p) => p.open)),
        content: name === 'bag' ? median(picked.map((p) => p.content)) : '',
      });
    }
  }
}
await browser.close();
fs.mkdirSync(path.join(here, '..', 'test-results'), { recursive: true });
fs.writeFileSync(path.join(here, '..', 'test-results', 'overlay-timings.json'), JSON.stringify({ rows, raw }, null, 2));
console.table(rows);
