import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Hosts no test may reach: the deployed backends, the live shop and the real Razorpay script. */
export const BLOCKED_HOSTS = /onrender\.com|vasukriti\.store|checkout\.razorpay\.com/;

/**
 * Seeded photos stored as Cloudinary URLs (stack/seed.js). The browser asks Cloudinary for them
 * through the shop's loader; each is answered with the frontend's own image of the same file name.
 */
export const CLOUDINARY_HOST = 'https://res.cloudinary.com/**';
const PUBLIC_IMAGES = path.resolve(__dirname, '../frontend/public/images');

export const BASE_URL = () => process.env.E2E_BASE_URL as string;
export const API_URL = () => process.env.E2E_API_URL as string;
/** The second backend: the same shop with Shiprocket set up against a fake Shiprocket (stack/backend.js). */
export const SHIPROCKET_API_URL = () => process.env.E2E_SHIPROCKET_API_URL as string;

export interface SeededProduct {
  id: string;
  slug: string;
  name: string;
  price: number;
  stock: number;
}
export interface Seed {
  /** Category for products a test creates for itself (no image, so it is not on the home page). */
  scratchCategory: string;
  categories: Record<'bangle-bracelets' | 'bracelets' | 'earrings' | 'necklace' | 'rings', string>;
  products: Record<string, SeededProduct>;
}
export const seed = (): Seed => JSON.parse(process.env.E2E_SEED as string);

/** Settings the seed stores (stack/seed.js); tests check the shop reads them. */
export const SETTINGS = {
  phone: '+91 98765 43210',
  email: 'care@shop.e2e.test',
  freeShippingThreshold: 2500,
  shippingCharge: 79,
  gstRate: 3,
};

/** A random client address per test, so the API's per-IP rate limits never cross tests. */
const randomIp = () => `10.${crypto.randomInt(1, 255)}.${crypto.randomInt(0, 255)}.${crypto.randomInt(1, 255)}`;

export interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/** Mail the shop sent to an address (kept by the stub transport, stack/backend.js), oldest first. */
export async function mailTo(address: string): Promise<Mail[]> {
  const res = await fetch(`${process.env.E2E_MAILBOX_URL}?to=${encodeURIComponent(address)}`);
  return res.json();
}

/** The first link in the newest mail to an address whose path matches, waiting for it to arrive. */
export async function linkInMail(address: string, pathPart: string): Promise<URL> {
  let found: string | undefined;
  await expect
    .poll(async () => {
      const mails = await mailTo(address);
      for (const mail of mails.reverse()) {
        const links = [...`${mail.html} ${mail.text}`.matchAll(/https?:\/\/[^\s"'<>]+/g)].map((m) => m[0].replace(/&amp;/g, '&'));
        found = links.find((l) => l.includes(pathPart));
        if (found) return true;
      }
      return false;
    }, { message: `no mail to ${address} with a ${pathPart} link` })
    .toBe(true);
  return new URL(found as string);
}

export interface ApiResponse<T = any> {
  status: number;
  body: T;
}

/** A small API client for arranging and checking data; every call carries the test's client IP. */
export class Api {
  constructor(
    public ip: string,
    public token?: string,
    /** Another backend's API (SHIPROCKET_API_URL); the first backend's by default. */
    public base?: string
  ) {}

  as(token: string) {
    return new Api(this.ip, token, this.base);
  }

  /** The same client, talking to the Shiprocket backend. */
  onShiprocket() {
    return new Api(this.ip, this.token, SHIPROCKET_API_URL());
  }

  async call<T = any>(method: string, path: string, body?: unknown): Promise<ApiResponse<T>> {
    const res = await fetch(`${this.base ?? API_URL()}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': this.ip,
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let parsed: any = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // not JSON
    }
    return { status: res.status, body: parsed };
  }

  get<T = any>(path: string) {
    return this.call<T>('GET', path);
  }
  post<T = any>(path: string, body?: unknown) {
    return this.call<T>('POST', path, body ?? {});
  }
  put<T = any>(path: string, body?: unknown) {
    return this.call<T>('PUT', path, body ?? {});
  }
  patch<T = any>(path: string, body?: unknown) {
    return this.call<T>('PATCH', path, body ?? {});
  }
  delete<T = any>(path: string) {
    return this.call<T>('DELETE', path);
  }
}

export interface Session {
  email: string;
  password: string;
  token: string;
  refreshToken: string;
  user: any;
}

export const newPassword = () => `Pw1!${crypto.randomBytes(9).toString('base64url')}`;
export const uniqueEmail = (tag = 'shopper') => `${tag}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}@shop.e2e.test`;

/** Registers a customer through the API (AUTO_VERIFY_EMAIL makes it verified at once). */
export async function registerCustomer(api: Api, overrides: Record<string, string> = {}): Promise<Session> {
  const email = overrides.email ?? uniqueEmail();
  const password = overrides.password ?? newPassword();
  const res = await api.post('/auth/register', { fullName: 'Meera Shopper', email, password, ...overrides });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const { user, token, refreshToken } = res.body.data;
  return { email, password, token, refreshToken, user };
}

export async function login(api: Api, email: string, password: string): Promise<Session> {
  const res = await api.post('/auth/login', { email, password });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const { user, token, refreshToken } = res.body.data;
  return { email, password, token, refreshToken, user };
}

export const adminLogin = (api: Api) => login(api, process.env.E2E_ADMIN_EMAIL as string, process.env.E2E_ADMIN_PASSWORD as string);
export const staffLogin = (api: Api) => login(api, process.env.E2E_STAFF_EMAIL as string, process.env.E2E_STAFF_PASSWORD as string);

/** Puts a session in the browser the way the login page does, before any page script runs. */
export async function signIn(context: BrowserContext, session: Session) {
  await context.addInitScript((s) => {
    if (sessionStorage.getItem('e2e-signed-in')) return; // only on the first page load: logout must stick
    sessionStorage.setItem('e2e-signed-in', '1');
    localStorage.setItem('token', s.token);
    localStorage.setItem('refreshToken', s.refreshToken);
    localStorage.setItem(
      'auth-storage',
      JSON.stringify({ state: { user: s.user, token: s.token, refreshToken: s.refreshToken, isAuthenticated: true }, version: 0 })
    );
  }, session);
}

export interface CartLine {
  product: any;
  quantity: number;
}

/** Fills the browser cart with products as the API returns them. */
export async function fillCart(context: BrowserContext, api: Api, lines: { slug: string; quantity: number }[], couponCode: string | null = null) {
  const items = [];
  for (const { slug, quantity } of lines) {
    const res = await api.get(`/products/${slug}`);
    expect(res.status).toBe(200);
    const product = res.body.data.product ?? res.body.data;
    items.push({ product, quantity, price: product.price });
  }
  await context.addInitScript(
    ([cart]) => {
      if (sessionStorage.getItem('e2e-cart-filled')) return;
      sessionStorage.setItem('e2e-cart-filled', '1');
      localStorage.setItem('cart-storage', cart);
    },
    [JSON.stringify({ state: { items, couponCode }, version: 0 })]
  );
}

export const cartInStorage = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('cart-storage') || '{"state":{"items":[]}}').state);

/** "₹1,234.50" -> 1234.5 */
export const rupees = (text: string) => Number(String(text).replace(/[^0-9.]/g, '').replace(/^\.+|\.+$/g, ''));

/** Creates a product of its own for a test that changes stock or other data (seeded ones stay as they are). */
export async function createProduct(admin: Api, overrides: Record<string, unknown> = {}) {
  const name = `E2E Piece ${crypto.randomBytes(4).toString('hex')}`;
  const res = await admin.post('/products', {
    name,
    description: `${name}, made for one test`,
    category: seed().scratchCategory,
    price: 640,
    stock: 1,
    sku: `E2E-${crypto.randomBytes(5).toString('hex')}`,
    images: [{ url: '/images/hero-2.jpg', publicId: 'e2e/hero-2', alt: name, isPrimary: true }],
    ...overrides,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.product ?? res.body.data;
}

type Fixtures = {
  ip: string;
  api: Api;
  /** Page errors and console errors seen during the test; checked by tests that care. */
  pageErrors: string[];
};

export const test = base.extend<Fixtures>({
  // global-setup.ts sets the URL after the config is read, so it is picked up here
  baseURL: async ({}, use) => {
    await use(BASE_URL());
  },
  ip: async ({}, use) => {
    await use(randomIp());
  },
  api: async ({ ip }, use) => {
    await use(new Api(ip));
  },
  pageErrors: async ({}, use) => {
    await use([]);
  },
  context: async ({ context, ip }, use) => {
    // Nothing leaves this machine for the deployed shop, its backends or Razorpay
    await context.route(BLOCKED_HOSTS, (route) => route.abort('blockedbyclient'));
    await context.route(CLOUDINARY_HOST, (route) => {
      const file = path.basename(new URL(route.request().url()).pathname);
      const local = path.join(PUBLIC_IMAGES, file);
      if (!/^[\w.-]+$/.test(file) || !fs.existsSync(local)) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ status: 200, contentType: 'image/jpeg', body: fs.readFileSync(local) });
    });
    // Every browser call to the API carries this test's client IP (see Api)
    await context.route(`${API_URL()}/**`, (route) =>
      route.continue({ headers: { ...route.request().headers(), 'x-forwarded-for': ip } })
    );
    await use(context);
  },
  page: async ({ page, pageErrors }, use) => {
    page.on('pageerror', (error) => pageErrors.push(`pageerror: ${error.message}`));
    await use(page);
  },
});

export { expect };
export type { Page, BrowserContext };
