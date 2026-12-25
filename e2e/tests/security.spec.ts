import crypto from 'node:crypto';
import { test, expect, adminLogin, registerCustomer, signIn, createProduct, seed, SETTINGS } from '../fixtures';

/**
 * Security checks from the browser's side: the Google button only with configuration, prices
 * and payments decided by the server, admin secrets never sent to the browser, and pages that
 * run under the Content-Security-Policy without breaking it.
 */

test.describe('security', () => {
  test('without NEXT_PUBLIC_GOOGLE_CLIENT_ID there is no Google button and Google is never contacted', async ({ page }) => {
    const googleRequests: string[] = [];
    page.on('request', (request) => {
      if (/accounts\.google\.com/.test(request.url())) googleRequests.push(request.url());
    });
    for (const path of ['/login', '/register']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByTestId('google-sign-in')).toHaveCount(0);
    }
    expect(googleRequests).toEqual([]);
  });

  test('an order with tampered prices, totals and statuses is priced and set by the server', async ({ api }) => {
    const admin = api.as((await adminLogin(api)).token);
    const product = await createProduct(admin, { price: 1800, stock: 3 });
    const buyer = await registerCustomer(api);
    const shopper = api.as(buyer.token);
    const res = await shopper.post('/orders', {
      items: [{ product: product._id, quantity: 1, price: 1, subtotal: 1 }],
      shippingAddress: { fullName: 'Meera Shopper', phone: '9876543210', addressLine1: '1 Test Lane', city: 'Jaipur', state: 'Rajasthan', pincode: '302001' },
      paymentMethod: 'cod',
      subtotal: 1,
      discount: 1799,
      shippingCharge: 0,
      totalAmount: 1,
      paymentStatus: 'completed',
      orderStatus: 'delivered',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const order = res.body.data.order;
    expect(order.items[0].price).toBe(1800);
    expect(order.subtotal).toBe(1800);
    expect(order.discount).toBe(0);
    const shipping = 1800 >= SETTINGS.freeShippingThreshold ? 0 : SETTINGS.shippingCharge;
    expect(order.totalAmount).toBe(1800 + shipping);
    expect(order.paymentStatus).toBe('pending');
    expect(order.orderStatus).toBe('pending');
  });

  test('a forged payment verification is refused and the order stays unpaid', async ({ api }) => {
    const admin = api.as((await adminLogin(api)).token);
    const product = await createProduct(admin, { price: 900, stock: 2 });
    const buyer = api.as((await registerCustomer(api)).token);
    const placed = await buyer.post('/orders', {
      items: [{ product: product._id, quantity: 1 }],
      shippingAddress: { fullName: 'Meera Shopper', phone: '9876543210', addressLine1: '1 Test Lane', city: 'Jaipur', state: 'Rajasthan', pincode: '302001' },
      paymentMethod: 'razorpay',
    });
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
    const orderId = placed.body.data.order._id;
    const started = await buyer.post('/payment/create-order', { orderId });
    expect(started.status, JSON.stringify(started.body)).toBe(200);

    const forged = await buyer.post('/payment/verify', {
      orderId,
      razorpay_order_id: started.body.data.id,
      razorpay_payment_id: 'pay_forged123',
      razorpay_signature: crypto.createHmac('sha256', 'not-the-key-secret').update(`${started.body.data.id}|pay_forged123`).digest('hex'),
    });
    expect(forged.status).toBe(400);
    const status = await buyer.get(`/payment/status/${orderId}`);
    expect(status.body.data.paymentStatus).toBe('pending');
    // Nor can the shopper mark it paid themselves
    expect((await buyer.put(`/orders/${orderId}/payment`, { paymentStatus: 'completed' })).status).toBe(403);
  });

  test('payment and email keys are not settings: the admin page shows only whether the server has them, and a key sent is never stored', async ({ page, context, api, isMobile }) => {
    test.skip(isMobile, 'the admin panel is used on a desktop');
    const session = await adminLogin(api);
    const admin = api.as(session.token);
    const secret = `e2e-dummy-secret-${crypto.randomBytes(6).toString('hex')}`;
    const current = (await admin.get('/settings')).body.data;
    expect(Object.keys(current.paymentGateways)).toEqual(['cod']);
    expect(current.email).toBeUndefined();
    const saved = await admin.put('/settings', {
      ...current,
      paymentGateways: { ...current.paymentGateways, razorpay: { enabled: true, keySecret: secret } },
      email: { smtp: { password: secret } },
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(JSON.stringify(saved.body)).not.toContain(secret);
    expect(JSON.stringify((await admin.get('/settings')).body)).not.toContain(secret);

    await signIn(context, session);
    await page.goto('/admin/settings');
    await expect(page.getByRole('tab', { name: 'Email' })).toHaveCount(0);
    await page.getByRole('tab', { name: 'Payment' }).click();
    await expect(page.getByText('These keys are set on the server (Render), not here.')).toBeVisible();
    const status = page.getByTestId('server-key-status');
    // The e2e backend runs with dummy Razorpay and mail keys, and no Google client id
    await expect(status.getByRole('listitem').filter({ hasText: 'Online payment (Razorpay)' })).toContainText('Configured');
    await expect(status.getByRole('listitem').filter({ hasText: 'Sign in with Google' })).toContainText('Not configured');
    // and without Shiprocket (the second, Shiprocket backend is used only by shiprocket.spec.ts)
    await expect(status.getByRole('listitem').filter({ hasText: 'Shipping (Shiprocket)' })).toContainText('Not configured');
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await expect(page.getByLabel(/Key Secret|Key ID|Secret Key|Publishable Key/)).toHaveCount(0);
    expect(await page.content()).not.toContain(secret);
  });

  test('storefront pages and sign-in pages run without Content-Security-Policy violations', async ({ page, context, api }) => {
    await page.addInitScript(() => {
      (window as unknown as { __csp: string[] }).__csp = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        (window as unknown as { __csp: string[] }).__csp.push(`${event.violatedDirective} ${event.blockedURI}`);
      });
    });
    const headers = (await page.goto('/'))?.headers() ?? {};
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['x-content-type-options']).toBe('nosniff');

    const product = Object.values(seed().products)[0];
    await signIn(context, await registerCustomer(api));
    const violations: string[] = [];
    for (const path of ['/', '/shop', `/products/${product.slug}`, '/cart', '/login', '/register', '/account', '/checkout']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      violations.push(...(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).map((v) => `${path}: ${v}`));
    }
    expect(violations).toEqual([]);
  });
});
