import { test, expect, Api, registerCustomer, signIn, adminLogin, createProduct, type Page, type Session } from '../fixtures';
import crypto from 'node:crypto';

/**
 * Every storefront page at the narrowest phone (320 px), a tablet (768 px) and a wide screen
 * (1920 px): nothing scrolls sideways, the page's main element shows, and on a phone the fixed
 * bottom bar never covers the page's main button. The phone project runs 320 and 768 (touch);
 * the desktop project runs 1024 (a tablet held sideways) and 1920. The full matrix of ten sizes is in scripts/responsive-audit.mjs.
 */

const address = { fullName: 'Meera Shopper', phone: '9876501234', addressLine1: '14 Lotus Street', city: 'Jaipur', state: 'Rajasthan', pincode: '302001' };

interface Route {
  name: string;
  path: (ctx: Shared) => string;
  /** The element that must be visible on the page. */
  key: (page: Page) => ReturnType<Page['locator']>;
  auth?: boolean;
  cart?: boolean;
  /** The page's main button: on a phone the bottom bar must not cover it. */
  cta?: (page: Page) => ReturnType<Page['locator']>;
}

interface Shared {
  buyer: Session;
  orderId: string;
  cart: string;
}

const h1 = (page: Page) => page.getByRole('heading', { level: 1 }).first();

const ROUTES: Route[] = [
  { name: 'home', path: () => '/', key: h1 },
  { name: 'shop', path: () => '/shop', key: (p) => p.locator('article').first() },
  { name: 'shop filtered and sorted', path: () => '/shop?category=earrings&minPrice=0&maxPrice=1000&sort=price', key: (p) => p.locator('article').first() },
  { name: 'empty category', path: () => '/shop?category=gift-sets&maxPrice=1', key: (p) => p.getByText(/No products found/i) },
  { name: 'product', path: () => '/products/charm-link-bracelet', key: h1, cta: (p) => p.getByRole('button', { name: 'Add to bag', exact: true }) },
  { name: 'sold-out product', path: () => '/products/enamel-segmented-bangle-black-pearl', key: h1 },
  { name: 'bag', path: () => '/cart', cart: true, key: h1, cta: (p) => p.getByRole('button', { name: /Proceed to Checkout/ }) },
  { name: 'empty bag', path: () => '/cart', key: (p) => p.getByRole('heading', { name: 'Your bag is empty' }) },
  { name: 'checkout', path: () => '/checkout', auth: true, cart: true, key: h1, cta: (p) => p.getByRole('button', { name: 'Continue to Payment' }) },
  { name: 'checkout start (guest)', path: () => '/checkout', cart: true, key: h1, cta: (p) => p.getByRole('button', { name: 'Continue as guest' }) },
  { name: 'guest thank-you', path: (c) => `/thank-you?orderId=${c.orderId}&orderNumber=VJ-TEST&guest=1`, key: h1 },
  { name: 'find my order', path: () => '/find-order', key: h1, cta: (p) => p.getByRole('button', { name: 'Email me the link' }) },
  { name: 'broken order link', path: () => '/order-status', key: h1 },
  { name: 'thank-you', path: (c) => `/thank-you?orderId=${c.orderId}&orderNumber=VJ-TEST`, auth: true, key: h1 },
  { name: 'account', path: () => '/account', auth: true, key: h1 },
  { name: 'orders', path: () => '/account/orders', auth: true, key: h1 },
  { name: 'order detail', path: (c) => `/orders/${c.orderId}`, auth: true, key: (p) => p.getByText('14 Lotus Street').first() },
  { name: 'addresses', path: () => '/account/addresses', auth: true, key: h1 },
  { name: 'wishlist', path: () => '/account/wishlist', auth: true, key: h1 },
  { name: 'profile', path: () => '/account/profile', auth: true, key: h1 },
  { name: 'password', path: () => '/account/password', auth: true, key: h1 },
  { name: 'login', path: () => '/login', key: (p) => p.getByRole('button', { name: 'Sign In' }) },
  { name: 'register', path: () => '/register', key: (p) => p.getByRole('button', { name: 'Create Account' }) },
  { name: 'forgot password', path: () => '/forgot-password', key: h1 },
  { name: 'reset password', path: () => '/reset-password?token=abc', key: h1 },
  { name: 'verify email', path: () => '/verify-email?token=abc', key: (p) => p.getByRole('heading').first() },
  { name: 'about', path: () => '/about', key: h1 },
  { name: 'contact', path: () => '/contact', key: h1 },
  { name: 'FAQ', path: () => '/faq', key: h1 },
  { name: 'shipping policy', path: () => '/policies/shipping', key: h1 },
  { name: 'returns policy', path: () => '/policies/returns', key: h1 },
  { name: 'privacy policy', path: () => '/policies/privacy', key: h1 },
  { name: 'terms', path: () => '/policies/terms', key: h1 },
  { name: 'search results', path: () => '/search?q=bangle', key: (p) => p.locator('article').first() },
  { name: 'no search results', path: () => '/search?q=tiara%26%3C%3E', key: h1 },
  { name: 'not found', path: () => '/no-such-page', key: (p) => p.getByRole('heading', { name: 'Page not found' }) },
];

const SIZES = {
  phone: [
    { width: 320, height: 568 },
    { width: 768, height: 1024 },
  ],
  desktop: [
    { width: 1024, height: 768 },
    { width: 1920, height: 1080 },
  ],
} as const;

let shared: Shared | undefined;

/** One customer with an order and a bag line for the whole file (registration is rate limited). */
async function sharedData(): Promise<Shared> {
  if (shared) return shared;
  const api = new Api(`10.${crypto.randomInt(1, 255)}.${crypto.randomInt(0, 255)}.${crypto.randomInt(1, 255)}`);
  const buyer = await registerCustomer(api);
  const admin = api.as((await adminLogin(api)).token);
  const product = await createProduct(admin, { price: 640, stock: 5 });
  const res = await api.as(buyer.token).post('/orders', { items: [{ product: product._id, quantity: 1 }], paymentMethod: 'cod', shippingAddress: address });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const piece = (await api.get('/products/charm-link-bracelet')).body.data.product;
  const cart = JSON.stringify({ state: { items: [{ product: piece, quantity: 1, price: piece.price }], couponCode: null }, version: 0 });
  shared = { buyer, orderId: res.body.data.order._id, cart };
  return shared;
}

/**
 * Nothing on the page reaches past the right edge of the screen; the culprits if something does.
 * Measured against the screen's width, not the page's: a phone zooms a page that is too wide out
 * until it fits, which widens the page's own viewport to match and hides the overflow.
 */
async function sidewaysOverflow(page: Page, width: number) {
  return page.evaluate((vw) => {
    if (document.documentElement.scrollWidth <= vw + 1) return null;
    const culprits = [...document.querySelectorAll('body *')]
      .filter((el) => el.getBoundingClientRect().right > vw + 1)
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String((el as HTMLElement).className).split(' ').slice(0, 3).join('.')}`);
    return { scrollWidth: document.documentElement.scrollWidth, vw, culprits };
  }, width);
}

for (const project of ['phone', 'desktop'] as const) {
  for (const size of SIZES[project]) {
    test.describe(`${size.width}x${size.height}`, () => {
      test.use({ viewport: size });
      test.beforeEach(({}, testInfo) => {
        test.skip(testInfo.project.name !== project, `${size.width} px runs in the ${project} project`);
      });

      for (const route of ROUTES) {
        test(`${route.name}: no sideways scrolling, main content visible`, async ({ page, context }) => {
          const data = await sharedData();
          if (route.auth) await signIn(context, data.buyer);
          if (route.cart) {
            await context.addInitScript((cart) => {
              if (sessionStorage.getItem('rs-cart')) return;
              sessionStorage.setItem('rs-cart', '1');
              localStorage.setItem('cart-storage', cart);
            }, data.cart);
          }
          await page.goto(route.path(data));
          await expect(route.key(page)).toBeVisible();
          await page.waitForLoadState('networkidle');
          expect(await sidewaysOverflow(page, size.width)).toBeNull();

          if (route.cta && size.width < 1024) {
            const cta = route.cta(page);
            await cta.scrollIntoViewIfNeeded();
            // The button is what a tap at its centre reaches: no bar or banner lies on top of it
            const onTop = await cta.evaluate((el) => {
              const r = el.getBoundingClientRect();
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              return !!hit && (hit === el || el.contains(hit));
            });
            expect(onTop, 'the main button is covered').toBe(true);
          }
        });
      }
    });
  }
}
