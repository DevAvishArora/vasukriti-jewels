import crypto from 'node:crypto';
import { test, expect, adminLogin, staffLogin, signIn, registerCustomer, createProduct, API_URL, type Page, type Api } from '../fixtures';

const uid = () => crypto.randomBytes(3).toString('hex');
/** A random word for names: the shop accepts only letters in a person's name. */
const word = () => [...crypto.randomBytes(5)].map((b) => String.fromCharCode(97 + (b % 26))).join('');
const toast = (page: Page, text: string | RegExp) => page.locator('[data-sonner-toast]').filter({ hasText: text }).first();

/** A tiny valid JPEG (1x1). */
const JPEG_1PX = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64'
);

let admin: Api;

test.describe('admin as admin', () => {
  test.skip(({ isMobile }) => isMobile, 'the admin panel is used on a desktop; the phone smoke test is below');

  let nativeDialogs: string[] = [];
  test.beforeEach(async ({ context, api, page }) => {
    const session = await adminLogin(api);
    admin = api.as(session.token);
    await signIn(context, session);
    // The admin asks and answers in the page: no window.alert or window.confirm
    nativeDialogs = [];
    page.on('dialog', async (dialog) => {
      nativeDialogs.push(`${dialog.type()}: ${dialog.message()}`);
      await dialog.dismiss();
    });
  });
  test.afterEach(() => {
    expect(nativeDialogs).toEqual([]);
  });

  test('the sidebar has every section', async ({ page }) => {
    await page.goto('/admin');
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    const nav = page.getByRole('navigation');
    for (const name of ['Dashboard', 'Categories', 'Products', 'Inventory', 'Orders', 'Customers', 'Users & Staff', 'Coupons', 'Reviews', 'CMS', 'Settings']) {
      await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
    }
  });

  test('dashboard numbers match the API, and low stock shows how many are left', async ({ page }) => {
    const kpi = { 'Total Orders': 'kpi-orders', 'Total Revenue': 'kpi-revenue' } as const;
    const card = (title: keyof typeof kpi) => page.getByTestId(`${kpi[title]}-value`);
    await page.goto('/admin');
    await expect(page.getByTestId('kpi-orders')).toContainText('Total Orders');
    await expect(page.getByTestId('kpi-revenue')).toContainText('Total Revenue');
    // Other tests place and deliver orders meanwhile: compare a fresh page with a fresh API answer
    await expect
      .poll(async () => {
        await page.goto('/admin');
        await expect(card('Total Orders')).toBeVisible();
        const stats = (await admin.get('/analytics/dashboard?period=30')).body.data;
        const shown = { orders: await card('Total Orders').innerText(), revenue: await card('Total Revenue').innerText() };
        return shown.orders === String(stats.orders.total) && shown.revenue.replace(/[^0-9.]/g, '') === String(stats.revenue.total);
      }, { timeout: 30_000 })
      .toBe(true);
    await expect(page.getByText(/^Only \d+ left in stock$/).first()).toBeVisible();
    await expect(page.getByText('Only  left in stock')).toHaveCount(0);
  });

  test.fixme('Total Orders counts every order placed in the period', async ({ page }) => {
    // Owner decision needed: the dashboard's "Total Orders" counts only orders that already
    // count as revenue (paid online, or COD once delivered), so new pending orders show as 0
    // while "Orders by Status" lists them. Count all non-cancelled orders, or rename the card?
    await page.goto('/admin');
  });

  test('a customer placing an order shows up in the order count', async ({ page, api }) => {
    await page.goto('/admin');
    const before = (await admin.get('/orders?limit=1')).body.data.pagination?.total;
    const buyer = await registerCustomer(api);
    const product = await createProduct(admin, { price: 500, stock: 2 });
    const placed = await api.as(buyer.token).post('/orders', {
      items: [{ product: product._id, quantity: 1 }],
      paymentMethod: 'cod',
      shippingAddress: { fullName: 'Asha A', phone: '9876500001', addressLine1: '1 First Street', city: 'Pune', state: 'MH', pincode: '411001' },
    });
    expect(placed.status).toBe(201);
    const after = (await admin.get('/orders?limit=1')).body.data.pagination?.total;
    if (typeof before === 'number') expect(after).toBeGreaterThan(before);
    await page.goto('/admin/orders');
    await expect(page.getByText(placed.body.data.order.orderNumber).first()).toBeVisible();
  });

  test.describe('products', () => {
    test('create through the form with a JPEG image; it appears in the shop', async ({ page }) => {
      const name = `Admin Made Ring ${uid()}`;
      await page.goto('/admin/products/new');
      await page.getByLabel('Product Name *').fill(name);
      await page.getByLabel('Description *').fill('Made through the admin form by the e2e suite.');
      await page.getByLabel('Category *').click();
      await page.getByRole('option', { name: 'Gift Sets' }).click();
      await page.getByLabel('SKU *').fill(`E2E-UI-${uid()}`);
      await page.getByLabel('Price (₹) *').fill('820');
      await page.getByLabel('Stock Quantity *').fill('4');
      await page.locator('input[type="file"]').first().setInputFiles({ name: 'ring.jpg', mimeType: 'image/jpeg', buffer: JPEG_1PX });
      await expect(toast(page, /uploaded/i)).toBeVisible();
      await page.getByRole('button', { name: 'Create Product' }).click();
      await expect(page).toHaveURL(/\/admin\/products$/);
      await expect(page.getByText(name).first()).toBeVisible();
      const found = await admin.get(`/products?search=${encodeURIComponent(name)}`);
      const product = found.body.data.products[0];
      expect(product.price).toBe(820);
      expect(product.stock).toBe(4);
      expect(product.images.length).toBe(1);
      await page.goto(`/products/${product.slug}`);
      await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    });

    test('the upload refuses an SVG in the browser and on the server', async ({ page }) => {
      await page.goto('/admin/products/new');
      const input = page.locator('input[type="file"]').first();
      expect(await input.getAttribute('accept')).not.toContain('svg');
      await input.setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
      await expect(toast(page, /Only JPEG, PNG, WebP, GIF or AVIF images can be uploaded/)).toBeVisible();
      // The server checks the bytes, whatever type the browser claims
      const form = new FormData();
      form.append('image', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], { type: 'image/png' }), 'evil.png');
      const res = await fetch(`${API_URL()}/upload/image`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${admin.token}`, 'X-Forwarded-For': admin.ip },
        body: form,
      });
      expect(res.status).toBe(400);
    });

    test('edit the price; the shop shows the new price', async ({ page }) => {
      const product = await createProduct(admin, { price: 610, stock: 2 });
      await page.goto(`/admin/products/${product._id}`);
      await expect(page.getByLabel('Price (₹) *')).toHaveValue('610');
      await page.getByLabel('Price (₹) *').fill('675');
      await page.getByRole('button', { name: /update product|save/i }).click();
      await expect(page).toHaveURL(/\/admin\/products$/);
      await page.goto(`/products/${product.slug}`);
      await expect(page.getByText('₹675', { exact: true }).first()).toBeVisible();
    });

    test('deactivate hides it from the shop but keeps it in the list; re-activate brings it back', async ({ page, api }) => {
      const product = await createProduct(admin, { price: 590, stock: 2 });
      await page.goto('/admin/products');
      await page.getByPlaceholder('Search products...').fill(product.name);
      await page.getByRole('button', { name: `Deactivate ${product.name}` }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Deactivate' }).click();
      const row = page.getByRole('row').filter({ hasText: product.name });
      await expect(row.getByText('Inactive')).toBeVisible();
      expect((await api.get(`/products?search=${encodeURIComponent(product.name)}`)).body.data.products).toHaveLength(0);
      await row.getByRole('button', { name: 'Re-activate' }).click();
      await expect(toast(page, 'Product re-activated')).toBeVisible();
      expect((await api.get(`/products?search=${encodeURIComponent(product.name)}`)).body.data.products).toHaveLength(1);
    });

    test('the form refuses a missing name and a negative price', async ({ page }) => {
      let sent = false;
      page.on('request', (r) => {
        if (r.method() === 'POST' && r.url().endsWith('/api/products')) sent = true;
      });
      await page.goto('/admin/products/new');
      await page.getByLabel('Price (₹) *').fill('-5');
      await page.getByRole('button', { name: 'Create Product' }).click();
      expect(sent).toBe(false);
    });
  });

  test.describe('categories', () => {
    test('create, rename, deactivate and re-activate a category', async ({ page }) => {
      const name = `E2E Anklets ${uid()}`;
      await page.goto('/admin/categories');
      await page.getByRole('button', { name: 'Add Category' }).click();
      await page.getByLabel('Category Name *').fill(name);
      await page.getByLabel('Description').fill('Made by the e2e suite');
      await page.getByRole('button', { name: 'Create Category' }).click();
      const row = page.getByRole('row').filter({ hasText: name });
      await expect(row).toBeVisible();
      await row.getByRole('button', { name: `Edit ${name}` }).click();
      await page.getByLabel('Category Name *').fill(`${name} Renamed`);
      await page.getByRole('button', { name: 'Update Category' }).click();
      const renamed = page.getByRole('row').filter({ hasText: `${name} Renamed` });
      await expect(renamed).toBeVisible();
      await renamed.getByRole('button', { name: `Deactivate ${name} Renamed` }).click();
      await page.getByRole('dialog').getByRole('button', { name: /deactivate/i }).click();
      await expect(toast(page, 'Category deactivated')).toBeVisible();
      await expect(renamed.getByText('Inactive')).toBeVisible();
      await renamed.getByRole('button', { name: 'Re-activate' }).click();
      await expect(toast(page, 'Category re-activated')).toBeVisible();
    });

    test('a category with products cannot be deactivated', async ({ page }) => {
      const cat = (await admin.post('/categories', { name: `E2E Full ${uid()}` })).body.data;
      const category = cat.category ?? cat;
      await createProduct(admin, { category: category._id });
      await page.goto('/admin/categories');
      await page.getByRole('button', { name: `Deactivate ${category.name}` }).click();
      await page.getByRole('dialog').getByRole('button', { name: /deactivate/i }).click();
      await expect(page.locator('[data-sonner-toast]').filter({ hasText: /product/i }).first()).toBeVisible();
      await expect(page.getByRole('row').filter({ hasText: category.name }).getByText('Active', { exact: true })).toBeVisible();
    });
  });

  test.describe('orders', () => {
    async function freshOrder(api: Api) {
      const buyer = await registerCustomer(api);
      const product = await createProduct(admin, { price: 700, stock: 2 });
      const res = await api.as(buyer.token).post('/orders', {
        items: [{ product: product._id, quantity: 1 }],
        paymentMethod: 'cod',
        shippingAddress: { fullName: 'Asha A', phone: '9876500001', addressLine1: '1 First Street', city: 'Pune', state: 'MH', pincode: '411001' },
      });
      expect(res.status).toBe(201);
      return { order: res.body.data.order, product };
    }

    const pick = async (page: Page, label: string) => {
      await page.getByLabel('Order Status').click();
      await page.getByRole('option', { name: label }).click();
      await page.getByRole('button', { name: 'Update Status' }).click();
    };

    test('allowed moves succeed and a refused one shows the server reason', async ({ page, api }) => {
      const { order } = await freshOrder(api);
      await page.goto(`/admin/orders/${order._id}`);
      await pick(page, 'Confirmed');
      await expect(toast(page, 'Order marked confirmed')).toBeVisible();
      await pick(page, 'Delivered');
      await expect(toast(page, 'Cannot change an order from confirmed to delivered')).toBeVisible();
      expect((await admin.get(`/orders/${order._id}`)).body.data.order.orderStatus).toBe('confirmed');
      await pick(page, 'Shipped');
      await expect(toast(page, 'Order marked shipped')).toBeVisible();
      await pick(page, 'Delivered');
      await expect(toast(page, 'Order marked delivered')).toBeVisible();
      await pick(page, 'Cancelled');
      await expect(toast(page, /Cannot change an order from delivered to cancelled/)).toBeVisible();
    });

    test('cancelling gives the stock back, once', async ({ page, api }) => {
      const { order, product } = await freshOrder(api);
      const stock = async () => (await api.get(`/products/${product.slug}`)).body.data.product?.stock ?? (await api.get(`/products/${product.slug}`)).body.data.stock;
      expect(await stock()).toBe(1);
      await page.goto(`/admin/orders/${order._id}`);
      await pick(page, 'Cancelled');
      await expect(toast(page, 'Order marked cancelled')).toBeVisible();
      expect(await stock()).toBe(2);
      // A second cancel is refused and does not add stock again
      expect((await admin.put(`/orders/${order._id}/status`, { status: 'cancelled' })).status).toBe(400);
      expect(await stock()).toBe(2);
    });

    test('tracking marks the order shipped', async ({ page, api }) => {
      const { order } = await freshOrder(api);
      // Tracking is added to an order being processed
      expect((await admin.put(`/orders/${order._id}/status`, { status: 'processing' })).status).toBe(200);
      await page.goto(`/admin/orders/${order._id}`);
      await page.getByLabel('Tracking Number').fill('TRK123456');
      await page.getByLabel('Courier').fill('India Post');
      await page.getByRole('button', { name: 'Add Tracking & Mark as Shipped' }).click();
      await expect.poll(async () => (await admin.get(`/orders/${order._id}`)).body.data.order.orderStatus).toBe('shipped');
    });
  });

  test.describe('coupons', () => {
    test('create, edit, turn off and delete a coupon', async ({ page, api }) => {
      const code = `E2E${uid().toUpperCase()}`;
      await page.goto('/admin/coupons/create');
      await page.getByLabel('Coupon Code *').fill(code.toLowerCase());
      await page.getByLabel('Description *').fill('Made by the e2e suite');
      await page.getByLabel('Discount Value *').fill('15');
      await page.getByLabel('Valid Until *').fill(new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 16));
      await page.getByRole('button', { name: 'Create Coupon' }).click();
      await expect(page).toHaveURL(/\/admin\/coupons$/);
      const row = page.getByRole('row').filter({ hasText: code });
      await expect(row).toBeVisible();

      await row.getByRole('button', { name: `Edit coupon ${code}` }).click();
      await page.getByLabel('Discount Value *').fill('20');
      await page.getByRole('button', { name: /update coupon|save/i }).click();
      await expect(page).toHaveURL(/\/admin\/coupons$/);
      await expect(page.getByRole('row').filter({ hasText: code })).toContainText('20%');

      const shopper = await registerCustomer(api);
      expect((await api.as(shopper.token).post('/coupons/validate', { code, orderAmount: 1000 })).body.data.discountAmount).toBe(200);

      await page.getByRole('row').filter({ hasText: code }).getByRole('switch').click();
      await expect.poll(async () => (await api.as(shopper.token).post('/coupons/validate', { code, orderAmount: 1000 })).status).not.toBe(200);

      await page.getByRole('row').filter({ hasText: code }).getByRole('button', { name: `Delete coupon ${code}` }).click();
      await page.getByRole('dialog').getByRole('button', { name: /delete/i }).click();
      await expect(page.getByRole('row').filter({ hasText: code })).toHaveCount(0);
    });

    test('a percentage over 100 is refused', async ({ page }) => {
      const code = `E2E${uid().toUpperCase()}`;
      await page.goto('/admin/coupons/create');
      await page.getByLabel('Coupon Code *').fill(code);
      await page.getByLabel('Description *').fill('Too generous');
      await page.getByLabel('Discount Value *').fill('150');
      await page.getByLabel('Valid Until *').fill(new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 16));
      let sent = false;
      page.on('request', (r) => {
        if (r.method() === 'POST' && r.url().endsWith('/api/coupons')) sent = true;
      });
      await page.getByRole('button', { name: 'Create Coupon' }).click();
      await expect(toast(page, /100/)).toBeVisible();
      await expect(page.getByText(/100%/).first()).toBeVisible();
      expect(sent).toBe(false);
      expect((await admin.get(`/coupons?search=${code}`)).body.data.coupons ?? []).toHaveLength(0);
    });
  });

  test('customers: a new customer is listed and opens', async ({ page, api }) => {
    const customer = await registerCustomer(api, { fullName: `Kavya ${word()}` });
    await page.goto('/admin/customers');
    await page.getByPlaceholder('Search by name or email...').fill(customer.email);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    const row = page.getByRole('row').filter({ hasText: customer.email });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: /^View / }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/customers/${customer.user._id ?? customer.user.id}`));
    await expect(page.getByText(customer.email).first()).toBeVisible();
  });

  test('users: verified accounts say Verified', async ({ page }) => {
    await page.goto('/admin/users');
    // Other tests register customers all the time: find the account rather than rely on page 1
    await page.getByPlaceholder('Search by name, email, or phone...').fill('staff@shop.e2e.test');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    const row = page.getByRole('row').filter({ hasText: 'staff@shop.e2e.test' });
    await expect(row.getByText('Verified', { exact: true })).toBeVisible();
    await expect(row.getByText('Pending', { exact: true })).toHaveCount(0);
  });

  test('inventory: updating stock is saved', async ({ page, api }) => {
    const product = await createProduct(admin, { stock: 3 });
    await page.goto('/admin/inventory');
    await page.getByPlaceholder('Search by product name or SKU...').fill(product.name);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('button', { name: `Update stock of ${product.name}` }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('spinbutton').first().fill('9');
    await dialog.getByRole('button', { name: /update|save/i }).last().click();
    await expect.poll(async () => (await api.get(`/products/${product.slug}`)).body.data.product?.stock).toBe(9);
  });

  test('reviews: approving a pending review publishes it', async ({ page, api }) => {
    const product = await createProduct(admin, { stock: 3 });
    const author = await registerCustomer(api, { fullName: `Riya ${word()}` });
    const title = `Moderated ${uid()}`;
    expect((await api.as(author.token).post('/reviews', { product: product._id, rating: 4, title, comment: 'Waiting for the moderation step.' })).status).toBe(201);
    await page.goto('/admin/reviews');
    await page.getByRole('button', { name: `Approve review by ${author.user.fullName}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: /approve|confirm/i }).last().click();
    await expect.poll(async () => JSON.stringify((await api.get(`/reviews/product/${product._id}`)).body)).toContain(title);
  });

  test('CMS: the overview counts are real, and a new FAQ appears on the FAQ page once published', async ({ page }) => {
    await page.goto('/admin/cms');
    await expect(page.getByTestId('cms-count-hero-section')).toContainText('1 Active');
    await expect(page.getByTestId('cms-count-why-choose-us')).toContainText('3 Active');
    await expect(page.getByText('24 Active')).toHaveCount(0);

    const question = `Is gift wrapping available ${uid()}?`;
    const created = await admin.post('/cms/faq', { question, answer: 'Yes, at checkout.', category: 'orders', isActive: true, isDraft: false });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    await page.goto('/faq');
    await expect(page.getByRole('button', { name: question })).toBeVisible();
  });

  test('CMS: the FAQ editor creates a question', async ({ page }) => {
    const question = `Do you ship abroad ${uid()}?`;
    await page.goto('/admin/cms/faq');
    await page.getByRole('button', { name: /add|new|create/i }).first().click();
    await page.getByLabel('Question *').fill(question);
    await page.getByLabel('Answer *').fill('Not yet, only within India.');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(toast(page, 'FAQ created successfully')).toBeVisible();
  });

  test.describe('settings', () => {
    // These tests change the one Settings record: run them one after the other
    test.describe.configure({ mode: 'serial' });

    test('settings: a change is saved, and a script link is refused', async ({ page }) => {
      await page.goto('/admin/settings');
      const description = page.getByLabel('Site Description');
      await expect(description).not.toHaveValue('');
      const original = await description.inputValue();
      const changed = `Handcrafted jewellery ${uid()}`;
      await description.fill(changed);
      await page.getByRole('button', { name: 'Save Changes' }).click();
      await expect(toast(page, 'Settings saved successfully')).toBeVisible();
      expect((await admin.get('/settings')).body.data.siteDescription).toBe(changed);

      // Put it back, through the API, so nothing else sees the change
      const current = (await admin.get('/settings')).body.data;
      expect((await admin.patch('/settings/general', { siteDescription: original })).status === 200 || (await admin.put('/settings', { ...current, siteDescription: original })).status === 200).toBe(true);

      await page.reload();
      await page.getByRole('tab', { name: 'Social' }).click();
      await page.getByLabel('YouTube').fill('javascript:alert(1)');
      await page.getByRole('button', { name: 'Save Changes' }).click();
      await expect(page.locator('[data-sonner-toast][data-type="error"]').first()).toBeVisible();
      await expect(toast(page, 'Settings saved successfully')).toHaveCount(0);
      expect((await admin.get('/settings')).body.data.socialMedia.youtube || '').not.toContain('javascript');
    });

    test('a changed street address shows on the contact page straight away', async ({ page }) => {
      const original = (await admin.get('/settings')).body.data.address.street;
      expect(original).toBe('12 Artisan Lane');
      const street = `12 Artisan Lane, Studio ${uid()}`;
      try {
        await page.goto('/admin/settings');
        await page.getByLabel('Street Address').fill(street);
        await page.getByRole('button', { name: 'Save Changes' }).click();
        await expect(toast(page, 'Settings saved successfully')).toBeVisible();
        expect((await admin.get('/settings')).body.data.address.street).toBe(street);
        await page.goto('/contact');
        await expect(page.getByRole('main')).toContainText(street);
      } finally {
        // Put it back through the address section alone, so no other setting is rewritten
        const address = (await admin.get('/settings')).body.data.address;
        expect((await admin.patch('/settings/address', { ...address, street: original })).status).toBe(200);
      }
    });
  });
});

test.describe('admin as staff', () => {
  test.beforeEach(async ({ context, api }) => {
    await signIn(context, await staffLogin(api));
  });

  test('staff see no Users or Settings, and those pages send them back', async ({ page, isMobile }) => {
    test.skip(isMobile, 'desktop sidebar');
    await page.goto('/admin');
    const nav = page.getByRole('navigation');
    await expect(nav.getByRole('link', { name: 'Products', exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Users & Staff' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Settings' })).toHaveCount(0);
    for (const path of ['/admin/users', '/admin/settings']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/admin$/);
    }
  });

  test('the API refuses staff on admin-only routes and allows panel routes', async ({ api }) => {
    const staff = api.as((await staffLogin(api)).token);
    expect((await staff.get('/users')).status).toBe(403);
    expect((await staff.put('/settings', { siteName: 'Hijacked' })).status).toBe(403);
    expect((await staff.get('/orders?limit=1')).status).toBe(200);
    expect((await staff.get('/inventory?limit=1')).status).toBe(200);
  });
});

test.describe('admin access', () => {
  test('a customer opening /admin is sent away', async ({ page, context, api }) => {
    await signIn(context, await registerCustomer(api));
    await page.goto('/admin/products');
    await expect(page).not.toHaveURL(/\/admin/);
  });

  test('a guest opening /admin is asked to log in', async ({ page }) => {
    await page.goto('/admin/products');
    await expect(page).toHaveURL(/\/login\?redirect=%2Fadmin%2Fproducts/);
  });

  test('phone: the admin dashboard loads', async ({ page, context, api, isMobile }) => {
    test.skip(!isMobile, 'phone smoke test');
    await signIn(context, await adminLogin(api));
    await page.goto('/admin');
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });
});

