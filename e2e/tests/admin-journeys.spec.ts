import crypto from 'node:crypto';
import { test, expect, adminLogin, signIn, registerCustomer, createProduct, API_URL, type Page, type Api } from '../fixtures';

/**
 * The admin panel's main journeys in the redesigned back office, and the upload fixes: images are
 * shrunk in the browser and sent one at a time, a refused or failed upload shows its reason and
 * never signs the admin out. Also: every page fits a 360 px phone, and the phone menu works.
 */

const uid = () => crypto.randomBytes(3).toString('hex');
const toast = (page: Page, text: string | RegExp) => page.locator('[data-sonner-toast]').filter({ hasText: text }).first();

/** A tiny valid JPEG (1x1). */
const JPEG_1PX = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64'
);
const jpeg = (name: string) => ({ name, mimeType: 'image/jpeg', buffer: JPEG_1PX });

/** Every native dialog (alert, confirm) a page opens: the admin uses in-page dialogs only. */
function watchNativeDialogs(page: Page): string[] {
  const seen: string[] = [];
  page.on('dialog', async (dialog) => {
    seen.push(`${dialog.type()}: ${dialog.message()}`);
    await dialog.dismiss();
  });
  return seen;
}

let admin: Api;

test.describe('admin journeys (desktop)', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop journeys; the phone checks are below');
  let nativeDialogs: string[] = [];

  test.beforeEach(async ({ context, api, page }) => {
    const session = await adminLogin(api);
    admin = api.as(session.token);
    await signIn(context, session);
    nativeDialogs = watchNativeDialogs(page);
  });

  test.afterEach(() => {
    expect(nativeDialogs, 'no window.alert or window.confirm').toEqual([]);
  });

  test('pages that used a second toast library now show their messages', async ({ page }) => {
    // Why choose us: a missing title is refused with a toast (nothing is saved)
    await page.goto('/admin/why-choose-us');
    await page.getByRole('button', { name: 'Add feature' }).click();
    await page.getByRole('button', { name: 'Save feature' }).click();
    await expect(toast(page, 'Title and description are required')).toBeVisible();

    // The About page editor (static pages): applying a template confirms with a toast
    await page.goto('/admin/cms/about');
    await expect(page).toHaveURL(/\/admin\/cms\/static\?page=about/);
    await page.getByRole('button', { name: /^Edit/ }).first().click();
    // A page with few sections opens the template picker by itself; otherwise open it
    const picker = page.getByRole('dialog', { name: 'Start from a template' });
    const templates = page.getByRole('button', { name: 'Templates' });
    await expect(picker.or(templates)).toBeVisible();
    if (!(await picker.isVisible())) await templates.click();
    await picker.getByRole('button').filter({ hasText: /section/ }).first().click();
    await expect(toast(page, /template applied/)).toBeVisible();
  });

  test('deleting asks in the page: Cancel keeps the product, Deactivate hides it', async ({ page, api }) => {
    const product = await createProduct(admin, { price: 590, stock: 2 });
    await page.goto('/admin/products');
    await page.getByPlaceholder('Search products...').fill(product.name);
    const row = page.getByRole('row').filter({ hasText: product.name });
    await expect(row).toBeVisible();

    await row.getByRole('button', { name: `Deactivate ${product.name}` }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: `Deactivate ${product.name}?` })).toBeVisible();
    // Focus starts on the safe choice
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row.getByText('Active', { exact: true })).toBeVisible();
    expect((await api.get(`/products?search=${encodeURIComponent(product.name)}`)).body.data.products).toHaveLength(1);

    // Escape cancels too
    await row.getByRole('button', { name: `Deactivate ${product.name}` }).click();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect((await api.get(`/products?search=${encodeURIComponent(product.name)}`)).body.data.products).toHaveLength(1);

    await row.getByRole('button', { name: `Deactivate ${product.name}` }).click();
    await dialog.getByRole('button', { name: 'Deactivate' }).click();
    await expect(toast(page, 'Product deactivated')).toBeVisible();
    await expect(row.getByText('Inactive', { exact: true })).toBeVisible();
    expect((await api.get(`/products?search=${encodeURIComponent(product.name)}`)).body.data.products).toHaveLength(0);
  });

  test('create a product with three images, then edit it: add a fourth, make it the main image and change the price', async ({ page }) => {
    // Not a word the search tests count ("bangle", "ring"): the seeded counts must not move
    const name = `Journey Piece ${uid()}`;
    await page.goto('/admin/products/new');
    await page.getByLabel('Product Name *').fill(name);
    await page.getByLabel('Description *').fill('Made through the redesigned admin form.');
    await page.getByLabel('Category *').click();
    await page.getByRole('option', { name: 'Gift Sets' }).click();
    await page.getByLabel('SKU *').fill(`E2E-J-${uid()}`);
    await page.getByLabel('Price (₹) *').fill('1150');
    await page.getByLabel('Discount (%)').fill('10');
    await expect(page.getByText('Sells at ₹1,035')).toBeVisible();
    await page.getByLabel('Stock Quantity *').fill('6');

    // Three at once: they are sent one after another, each with its own progress
    const uploads: number[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/api/upload/image')) uploads.push(Date.now());
    });
    await page.locator('input[type="file"]').first().setInputFiles([jpeg('a.jpg'), jpeg('b.jpg'), jpeg('c.jpg')]);
    await expect(toast(page, '3 images uploaded')).toBeVisible();
    await expect(page.getByTestId('uploaded-image')).toHaveCount(3);
    expect(uploads).toHaveLength(3);
    await expect(page.getByText('Main', { exact: true })).toHaveCount(1);

    await page.getByRole('button', { name: 'Create product' }).click();
    await expect(page).toHaveURL(/\/admin\/products$/);
    await expect(toast(page, 'Product created')).toBeVisible();
    const created = (await admin.get(`/products?search=${encodeURIComponent(name)}`)).body.data.products[0];
    expect(created.images).toHaveLength(3);
    expect(created.price).toBe(1150);
    expect(created.discount).toBe(10);

    // Edit: one more image, made the main one, and a new price
    await page.getByRole('row').filter({ hasText: name }).getByRole('button', { name: `Edit ${name}` }).click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await page.locator('input[type="file"]').first().setInputFiles([jpeg('d.jpg')]);
    await expect(toast(page, '1 image uploaded')).toBeVisible();
    await expect(page.getByTestId('uploaded-image')).toHaveCount(4);
    await page.getByTestId('uploaded-image').nth(3).getByRole('button', { name: 'Make main' }).click();
    await page.getByLabel('Description of image 4').fill('Worn on the wrist');
    await page.getByLabel('Price (₹) *').fill('1250');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page).toHaveURL(/\/admin\/products$/);
    const product = (await admin.get(`/products/${created.slug}`)).body.data.product;
    expect(product.price).toBe(1250);
    expect(product.images).toHaveLength(4);
    expect(product.images.filter((img: { isPrimary: boolean }) => img.isPrimary)).toHaveLength(1);
    expect(product.images[3]).toMatchObject({ isPrimary: true, alt: 'Worn on the wrist' });
  });

  test('the form marks what is missing beside each field and sends nothing', async ({ page }) => {
    let sent = false;
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/api/products')) sent = true;
    });
    await page.goto('/admin/products/new');
    await page.getByLabel('Price (₹) *').fill('-5');
    await page.getByRole('button', { name: 'Create product' }).click();
    await expect(page.getByText('Enter the product name.')).toBeVisible();
    await expect(page.getByText('The price must be more than ₹0.')).toBeVisible();
    await expect(page.getByLabel('Product Name *')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('Product Name *')).toBeFocused();
    expect(sent).toBe(false);
  });

  test('a large phone photo is shrunk in the browser before it is sent', async ({ page }) => {
    await page.goto('/admin/products/new');
    // A 4000 x 3000 photo, as a phone takes it, saved at full quality
    const big = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 4000;
      canvas.height = 3000;
      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
      const image = ctx.createImageData(4000, 3000);
      let seed = 7;
      for (let i = 0; i < image.data.length; i += 4) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        const x = (i / 4) % 4000;
        image.data[i] = (x / 16 + (seed % 48)) & 255;
        image.data[i + 1] = (120 + (seed % 64)) & 255;
        image.data[i + 2] = (60 + ((seed >> 8) % 64)) & 255;
        image.data[i + 3] = 255;
      }
      ctx.putImageData(image, 0, 0);
      const blob: Blob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b as Blob), 'image/jpeg', 1));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(binary);
    });
    const buffer = Buffer.from(big, 'base64');
    expect(buffer.length, 'the test photo is over the 5 MB limit').toBeGreaterThan(5 * 1024 * 1024);

    const sentSizes: number[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/api/upload/image')) sentSizes.push(r.postDataBuffer()?.length ?? 0);
    });
    await page.locator('input[type="file"]').first().setInputFiles({ name: 'IMG_2041.jpg', mimeType: 'image/jpeg', buffer });
    await expect(toast(page, '1 image uploaded')).toBeVisible({ timeout: 30_000 });
    expect(sentSizes).toHaveLength(1);
    expect(sentSizes[0]).toBeLessThan(5 * 1024 * 1024);
    expect(sentSizes[0]).toBeLessThan(buffer.length / 2);
  });

  test('an image the server refuses as too large shows the reason, and the admin stays signed in', async ({ page }) => {
    await page.route(`${API_URL()}/upload/image`, (route) =>
      route.fulfill({ status: 413, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'Each image must be 5 MB or smaller' }) })
    );
    await page.goto('/admin/products/new');
    const token = await page.evaluate(() => localStorage.getItem('token'));
    await page.locator('input[type="file"]').first().setInputFiles([jpeg('huge.jpg')]);
    const item = page.getByTestId('upload-item');
    await expect(item).toHaveAttribute('data-status', 'failed');
    await expect(item).toContainText('This image is too large. Each image must be 5 MB or smaller.');
    await expect(toast(page, 'huge.jpg could not be uploaded')).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/products\/new$/);
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBe(token);

    // The failed file can be dropped; the panel still works
    await item.getByRole('button', { name: 'Remove huge.jpg from the uploads' }).click();
    await expect(item).toHaveCount(0);
    await page.getByRole('link', { name: 'Products', exact: true }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Products' })).toBeVisible();
  });

  test('a server fault during an upload, even when the token refresh fails too, keeps the admin signed in; Retry then works', async ({ page }) => {
    // The upload is answered "token expired", and the refresh that follows meets a sleeping API
    await page.route(`${API_URL()}/upload/image`, (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'Token expired' }) })
    );
    await page.route(`${API_URL()}/auth/refresh-token`, (route) =>
      route.fulfill({ status: 502, contentType: 'text/html', body: '<html>Bad gateway</html>' })
    );
    await page.goto('/admin/products/new');
    const token = await page.evaluate(() => localStorage.getItem('token'));
    await page.locator('input[type="file"]').first().setInputFiles([jpeg('ring.jpg')]);
    const item = page.getByTestId('upload-item');
    await expect(item).toHaveAttribute('data-status', 'failed');
    await expect(item).toContainText(/could not store the image|try again/i);
    await expect(page).toHaveURL(/\/admin\/products\/new$/);
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBe(token);
    await expect(page.getByRole('heading', { level: 1, name: 'Add product' })).toBeVisible();

    // A server error on the upload itself is just as harmless
    await page.unroute(`${API_URL()}/upload/image`);
    await page.route(`${API_URL()}/upload/image`, (route) =>
      route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'The image could not be stored. Please try again.' }) })
    );
    await item.getByRole('button', { name: 'Retry' }).click();
    await expect(item).toContainText('The image could not be stored. Please try again.');
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBe(token);

    // The API is back: Retry uploads it
    await page.unroute(`${API_URL()}/upload/image`);
    await page.unroute(`${API_URL()}/auth/refresh-token`);
    await item.getByRole('button', { name: 'Retry' }).click();
    await expect(toast(page, '1 image uploaded')).toBeVisible();
    await expect(page.getByTestId('uploaded-image')).toHaveCount(1);
  });

  test('order journey: find a new order in the list, open it and move it to Confirmed', async ({ page, api }) => {
    const buyer = await registerCustomer(api);
    const product = await createProduct(admin, { price: 720, stock: 2 });
    const placed = await api.as(buyer.token).post('/orders', {
      items: [{ product: product._id, quantity: 1 }],
      paymentMethod: 'cod',
      shippingAddress: { fullName: 'Asha A', phone: '9876500001', addressLine1: '1 First Street', city: 'Pune', state: 'MH', pincode: '411001' },
    });
    expect(placed.status).toBe(201);
    const order = placed.body.data.order;

    await page.goto('/admin/orders');
    const row = page.getByRole('row').filter({ hasText: order.orderNumber });
    await expect(row).toBeVisible();
    await expect(row.getByText('Pending', { exact: true }).first()).toBeVisible();
    await row.getByText(order.orderNumber).click();
    await expect(page).toHaveURL(new RegExp(`/admin/orders/${order._id}$`));
    await page.getByLabel('Order Status').click();
    await page.getByRole('option', { name: 'Confirmed' }).click();
    await page.getByRole('button', { name: 'Update Status' }).click();
    await expect(toast(page, 'Order marked confirmed')).toBeVisible();
    expect((await admin.get(`/orders/${order._id}`)).body.data.order.orderStatus).toBe('confirmed');
  });
});

test.describe('admin on a phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'phone checks');

  test.beforeEach(async ({ context, api }) => {
    const session = await adminLogin(api);
    admin = api.as(session.token);
    await signIn(context, session);
  });

  test('the menu opens as a drawer, marks the current section and navigates', async ({ page }) => {
    await page.goto('/admin');
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await page.getByRole('button', { name: 'Open the admin menu' }).click();
    const drawer = page.getByRole('dialog', { name: 'Admin menu' });
    await expect(drawer.getByRole('link', { name: 'Dashboard', exact: true })).toHaveAttribute('aria-current', 'page');
    await drawer.getByRole('link', { name: 'Orders', exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/orders$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Orders' })).toBeVisible();
    await expect(drawer).toHaveCount(0);
  });

  test('no admin page is wider than a 360 px phone', async ({ page, api }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 360, height: 780 });
    const product = await createProduct(admin, { price: 990, stock: 3 });
    const buyer = await registerCustomer(api);
    const placed = await api.as(buyer.token).post('/orders', {
      items: [{ product: product._id, quantity: 1 }],
      paymentMethod: 'cod',
      shippingAddress: { fullName: 'Asha A', phone: '9876500001', addressLine1: '1 First Street, a long address line to wrap', city: 'Pune', state: 'MH', pincode: '411001' },
    });
    expect(placed.status).toBe(201);
    const staff = (await admin.get('/users?search=staff%40shop.e2e.test')).body.data.users[0];
    const coupon = (await admin.get('/coupons?search=WELCOME10')).body.data.coupons[0];
    const customerId = buyer.user._id ?? buyer.user.id;

    const paths = [
      '/admin',
      '/admin/analytics',
      '/admin/products',
      '/admin/products/new',
      `/admin/products/${product._id}`,
      '/admin/products/bulk-upload',
      '/admin/categories',
      '/admin/subcategories',
      '/admin/inventory',
      '/admin/orders',
      `/admin/orders/${placed.body.data.order._id}`,
      '/admin/customers',
      `/admin/customers/${customerId}`,
      '/admin/coupons',
      '/admin/coupons/create',
      `/admin/coupons/${coupon._id}/edit`,
      '/admin/reviews',
      '/admin/users',
      '/admin/users/create',
      `/admin/users/${staff._id}`,
      `/admin/users/${staff._id}/edit`,
      '/admin/settings',
      '/admin/cms',
      '/admin/cms/hero',
      '/admin/cms/brand-story',
      '/admin/cms/faq',
      '/admin/cms/promotional-bar',
      '/admin/cms/static',
      '/admin/cms/static?page=about',
      '/admin/why-choose-us',
    ];
    const tooWide: string[] = [];
    for (const path of paths) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      // Let the page's data arrive (skeletons gone)
      await expect(page.locator('.adm-skeleton')).toHaveCount(0, { timeout: 15_000 });
      const overflow = await page.evaluate(() => {
        const parts = [document.documentElement, document.getElementById('admin-main'), document.querySelector('.adm-content')];
        return Math.max(...parts.filter(Boolean).map((el) => (el as HTMLElement).scrollWidth - (el as HTMLElement).clientWidth));
      });
      if (overflow > 1) tooWide.push(`${path}: ${overflow}px too wide`);
    }
    expect(tooWide).toEqual([]);
  });
});
