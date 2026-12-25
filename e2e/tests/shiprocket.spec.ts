import crypto from 'node:crypto';
import {
  test,
  expect,
  adminLogin,
  registerCustomer,
  signIn,
  fillCart,
  createProduct,
  seed,
  uniqueEmail,
  API_URL,
  SHIPROCKET_API_URL,
  type Api,
  type Page,
  type Session,
} from '../fixtures';
import { fillShipping } from '../helpers/checkout';

/**
 * Shiprocket, end to end. The stack runs a second backend with Shiprocket set up against the fake
 * Shiprocket of the backend tests (stack/backend.js); these tests send the browser's API calls
 * there (viaShiprocket). Its PIN codes: 194101 has no courier, 799001 no cash on delivery,
 * 560100 a low wallet on the first courier booking; any other PIN is served with COD.
 * The first test checks the shop without Shiprocket (the first backend) is exactly as before.
 */

const NOT_SERVICEABLE = '194101';
const NO_COD = '799001';
const WALLET_LOW_ONCE = '560100';

/** Every API call the page makes goes to the Shiprocket backend (with the test's client IP). */
async function viaShiprocket(page: Page, ip: string) {
  await page.route(`${API_URL()}/**`, (route) =>
    route.continue({
      url: route.request().url().replace(API_URL(), SHIPROCKET_API_URL()),
      headers: { ...route.request().headers(), 'x-forwarded-for': ip },
    })
  );
}

const address = (pincode: string) => ({
  fullName: 'Meera Shopper',
  phone: '9876501234',
  addressLine1: '14 Lotus Street',
  city: 'Jaipur',
  state: 'Rajasthan',
  pincode,
});

/** A COD order on the Shiprocket backend, for a piece of its own. */
async function codOrder(api: Api, buyer: Session, pincode = '302001') {
  const admin = api.as((await adminLogin(api)).token);
  const product = await createProduct(admin, { price: 840, stock: 3, weight: 40 });
  const res = await api.as(buyer.token).onShiprocket().post('/orders', { items: [{ product: product._id, quantity: 1 }], paymentMethod: 'cod', shippingAddress: address(pincode) });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return { order: res.body.data.order, admin: admin.onShiprocket(), product };
}

/** A tracking update from "Shiprocket", with the run's webhook token. */
async function trackingUpdate(ip: string, awb: string, code: number, label: string, date: string) {
  const res = await fetch(`${SHIPROCKET_API_URL()}/shipping/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.E2E_SHIPROCKET_WEBHOOK_TOKEN as string, 'X-Forwarded-For': ip },
    body: JSON.stringify({
      awb,
      courier_name: 'Delhivery Surface',
      shipment_status: label,
      shipment_status_id: code,
      current_timestamp: '26 12 2026 18:00:00',
      etd: '2026-12-30 18:00:00',
      scans: [{ date, status: 'x', activity: label, location: 'Jaipur Hub', 'sr-status': code, 'sr-status-label': label }],
      date,
      is_return: 0,
    }),
  });
  expect(res.status).toBe(200);
}

/** Creates and books the shipment through the admin API (default courier). */
async function shipByApi(admin: Api, orderId: string) {
  expect((await admin.post(`/shipping/orders/${orderId}/shipment`, {})).status).toBe(201);
  const done = await admin.post(`/shipping/orders/${orderId}/shipment/continue`, {});
  expect(done.status, JSON.stringify(done.body)).toBe(200);
  return done.body.data.order;
}

async function fillAddress(page: Page, pincode: string) {
  await page.getByLabel('Full Name *').fill('Meera Shopper');
  await page.getByLabel('Phone Number *').fill('9876501234');
  await page.getByLabel('Address Line 1 *').fill('14 Lotus Street');
  await page.getByLabel('Pincode *').fill(pincode);
  await page.getByLabel('City *').fill('Leh');
  await page.getByLabel('State *').fill('Rajasthan');
  await page.getByRole('button', { name: 'Continue to Payment' }).click();
}

test.describe('Shiprocket not set up', () => {
  test('the storefront is exactly as before: Settings dates, no PIN check, COD at checkout', async ({ page, context, api }) => {
    const settings = await api.get('/settings/public');
    expect(settings.body.data.deliveryCheck).toBe(false);

    await page.goto(`/products/${Object.values(seed().products)[0].slug}`);
    await expect(page.getByTestId('delivery-estimate')).toBeVisible();
    await expect(page.getByTestId('delivery-check')).toHaveCount(0);

    // Checkout: no delivery line after the address
    const buyer = await registerCustomer(api);
    await signIn(context, buyer);
    await fillCart(context, api, [{ slug: Object.values(seed().products)[1].slug, quantity: 1 }]);
    await page.goto('/checkout');
    await fillShipping(page);
    await expect(page.getByRole('heading', { name: 'Payment Method' })).toBeVisible();
    await expect(page.getByTestId('checkout-delivery')).toHaveCount(0);
    await page.locator('label[for="cod"]').click();
    await expect(page.getByRole('button', { name: 'Review Order' })).toBeEnabled();
  });

  test('the admin order page says Shiprocket is not set up, and tracking by hand still ships the order', async ({ page, context, api }) => {
    const buyer = await registerCustomer(api);
    const admin = api.as((await adminLogin(api)).token);
    const product = await createProduct(admin, { price: 700, stock: 2 });
    // Any PIN code is taken: nobody is asked about delivery
    const placed = await api.as(buyer.token).post('/orders', { items: [{ product: product._id, quantity: 1 }], paymentMethod: 'cod', shippingAddress: address(NOT_SERVICEABLE) });
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
    const orderId = placed.body.data.order._id;
    await admin.put(`/orders/${orderId}/status`, { status: 'processing' });
    expect((await admin.post(`/shipping/orders/${orderId}/shipment`, {})).status).toBe(409);

    await signIn(context, await adminLogin(api));
    await page.goto(`/admin/orders/${orderId}`);
    await expect(page.getByTestId('shipment-not-configured')).toBeVisible();
    await page.getByLabel('Tracking Number').fill('IP123456789IN');
    await page.getByLabel('Courier').fill('India Post');
    await page.getByRole('button', { name: 'Add Tracking & Mark as Shipped' }).click();
    await expect(page.getByText('Tracking added and order marked shipped')).toBeVisible();
    expect((await admin.get(`/orders/${orderId}`)).body.data.order.orderStatus).toBe('shipped');
    await page.goto('/admin/orders');
    await expect(page.getByRole('heading', { name: 'Orders' })).toBeVisible();
    await expect(page.getByTestId('shipments-sync')).toHaveCount(0);
  });
});

test.describe('Shiprocket: delivery to a PIN code', () => {
  test('the product page checks a PIN code: dates and COD, no COD, not delivered', async ({ page, api, ip }) => {
    await viaShiprocket(page, ip);
    const admin = api.as((await adminLogin(api)).token);
    const product = await createProduct(admin, { price: 560, stock: 4, weight: 30 });
    await page.goto(`/products/${product.slug}`);
    const check = page.getByTestId('delivery-check');
    await expect(check).toBeVisible();

    await page.getByTestId('delivery-check-input').fill('302001');
    await check.getByRole('button', { name: 'Check' }).click();
    const result = page.getByTestId('delivery-check-result');
    await expect(result).toContainText(/Delivery to 302001 by \w{3}, \d{1,2} \w{3}/);
    await expect(result).toContainText('Cash on delivery available');
    // The courier's dates replace the Settings window
    await expect(page.getByTestId('delivery-estimate')).toHaveCount(0);

    await check.getByRole('button', { name: 'Change PIN code' }).click();
    await page.getByTestId('delivery-check-input').fill(NO_COD);
    await check.getByRole('button', { name: 'Check' }).click();
    await expect(result).toContainText('cash on delivery is not available there');

    await check.getByRole('button', { name: 'Change PIN code' }).click();
    await page.getByTestId('delivery-check-input').fill(NOT_SERVICEABLE);
    await check.getByRole('button', { name: 'Check' }).click();
    await expect(result).toContainText(`Sorry, we do not deliver to ${NOT_SERVICEABLE} yet.`);

    // Remembered on this device: the next product page answers at once
    await page.reload();
    await expect(page.getByTestId('delivery-check-result')).toContainText(`Sorry, we do not deliver to ${NOT_SERVICEABLE} yet.`);
  });

  test('checkout stops a PIN code no courier serves, with a way back to the address', async ({ page, context, api, ip }) => {
    await viaShiprocket(page, ip);
    const buyer = await registerCustomer(api);
    await signIn(context, buyer);
    await fillCart(context, api, [{ slug: Object.values(seed().products)[2].slug, quantity: 1 }]);
    await page.goto('/checkout');
    await fillAddress(page, NOT_SERVICEABLE);
    const notice = page.getByTestId('checkout-delivery');
    await expect(notice).toContainText(`we do not deliver to PIN code ${NOT_SERVICEABLE} yet`);
    await page.locator('label[for="razorpay"]').click();
    await expect(page.getByRole('button', { name: 'Review Order' })).toBeDisabled();
    await notice.getByRole('button', { name: 'Change address' }).click();
    await expect(page.getByLabel('Pincode *')).toBeVisible();
  });

  test('checkout turns cash on delivery off where couriers take none, and online payment still works', async ({ page, context, api, ip }) => {
    await viaShiprocket(page, ip);
    const buyer = await registerCustomer(api);
    await signIn(context, buyer);
    await fillCart(context, api, [{ slug: Object.values(seed().products)[3].slug, quantity: 1 }]);
    await page.goto('/checkout');
    await fillAddress(page, NO_COD);
    await expect(page.getByTestId('checkout-delivery')).toContainText(/Delivery to 799001 by/);
    await page.locator('label[for="cod"]').click();
    await expect(page.locator('label[for="cod"]')).toContainText('Cash on delivery is not available for this PIN code');
    await expect(page.getByRole('button', { name: 'Review Order' })).toBeDisabled();
    await page.locator('label[for="razorpay"]').click();
    await expect(page.getByRole('button', { name: 'Review Order' })).toBeEnabled();
  });
});

test.describe('Shiprocket: the admin shipment panel', () => {
  test('create, choose a courier, book; then a tracking update reaches the panel', async ({ page, context, api, ip }) => {
    const buyer = await registerCustomer(api);
    const { order, admin } = await codOrder(api, buyer);
    await viaShiprocket(page, ip);
    await signIn(context, await adminLogin(api));
    await page.goto(`/admin/orders/${order._id}`);

    await page.getByTestId('shipment-create').click();
    const couriers = page.getByTestId('shipment-couriers');
    await expect(couriers.getByText('Xpressbees Surface')).toBeVisible();
    await expect(couriers.getByRole('radio', { name: /Delhivery Surface/ })).toBeChecked();
    await couriers.getByRole('radio', { name: /Xpressbees Surface/ }).check();
    await page.getByTestId('shipment-book').click();

    await expect(page.getByTestId('shipment-awb')).toHaveText(/^SRAWB\d+$/);
    await expect(page.getByTestId('shipment-courier')).toHaveText('Xpressbees Surface');
    await expect(page.getByTestId('shipment-label')).toHaveAttribute('href', /labels\/\d+\.pdf$/);
    await expect(page.getByTestId('shipment-manifest')).toHaveAttribute('href', /manifests\/\d+\.pdf$/);
    await expect(page.getByTestId('shipment-cancel')).toBeVisible();
    const awb = (await page.getByTestId('shipment-awb').innerText()).trim();

    await trackingUpdate(ip, awb, 42, 'PICKED UP', '2026-12-26 15:00:00');
    await page.reload();
    await expect(page.getByTestId('shipment-timeline')).toContainText('Picked up');
    await expect(page.getByTestId('shipment-cancel')).toHaveCount(0);
    expect((await admin.get(`/orders/${order._id}`)).body.data.order.orderStatus).toBe('shipped');

    // Refresh tracking for every parcel on its way, from the orders list
    await page.goto('/admin/orders');
    await page.getByTestId('shipments-sync').click();
    await expect(page.getByText(/Checked \d+ parcels?/)).toBeVisible();
  });

  test('a failed booking shows why; booking again carries on without a second Shiprocket order', async ({ page, context, api, ip }) => {
    const buyer = await registerCustomer(api);
    const { order } = await codOrder(api, buyer, WALLET_LOW_ONCE);
    await viaShiprocket(page, ip);
    await signIn(context, await adminLogin(api));
    await page.goto(`/admin/orders/${order._id}`);
    await page.getByTestId('shipment-create').click();
    await page.getByTestId('shipment-book').click();
    await expect(page.getByTestId('shipment-error')).toContainText('wallet balance is too low');
    await page.getByTestId('shipment-book').click();
    await expect(page.getByTestId('shipment-awb')).toHaveText(/^SRAWB\d+$/);
    await expect(page.getByTestId('shipment-error')).toHaveCount(0);
  });

  test('cancelling the shipment before pickup, after an in-page confirmation, allows a new one', async ({ page, context, api, ip }) => {
    const buyer = await registerCustomer(api);
    const { order, admin } = await codOrder(api, buyer);
    await shipByApi(admin, order._id);
    await viaShiprocket(page, ip);
    await signIn(context, await adminLogin(api));
    await page.goto(`/admin/orders/${order._id}`);
    await page.getByTestId('shipment-cancel').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Cancel this shipment?');
    await dialog.getByRole('button', { name: 'Cancel shipment' }).click();
    await expect(page.getByTestId('shipment-create')).toHaveText('Create a new shipment');
    await expect(page.getByText('The previous shipment was cancelled')).toBeVisible();
  });
});

test.describe('Shiprocket: tracking for customers', () => {
  test('the signed-in order page shows the courier, tracking number, link, expected date and scans', async ({ page, context, api, ip }) => {
    const buyer = await registerCustomer(api);
    const { order, admin } = await codOrder(api, buyer);
    await viaShiprocket(page, ip);
    await signIn(context, buyer);
    await page.goto(`/orders/${order._id}`);
    await expect(page.getByTestId('tracking-empty')).toBeVisible();

    const shipped = await shipByApi(admin, order._id);
    const awb = shipped.shipment.awb;
    await trackingUpdate(ip, awb, 42, 'PICKED UP', '2026-12-26 15:00:00');
    await page.reload();
    const tracking = page.getByTestId('order-tracking');
    await expect(tracking.getByTestId('tracking-status')).toHaveText('Picked up by the courier');
    await expect(tracking.getByTestId('tracking-courier')).toHaveText('Delhivery Surface');
    await expect(tracking.getByTestId('tracking-awb')).toHaveText(awb);
    await expect(tracking.getByTestId('tracking-link')).toHaveAttribute('href', `https://shiprocket.co/tracking/${awb}`);
    await expect(tracking.getByTestId('tracking-events')).toContainText('Jaipur Hub');
    await expect(tracking.getByTestId('tracking-expected')).toHaveText('30 December 2026');
    await expect(page.getByTestId('order-delivery')).toHaveText('30 December 2026');
  });

  test('the guest order page: before shipping a plain sentence; after pickup the courier, tracking number and scans', async ({ page, api, ip }) => {
    const admin = api.as((await adminLogin(api)).token);
    const product = await createProduct(admin, { price: 620, stock: 2 });
    const phone = `98${String(crypto.randomInt(0, 99999999)).padStart(8, '0')}`;
    const placed = await api.onShiprocket().post('/guest/orders', {
      items: [{ product: product._id, quantity: 1 }],
      paymentMethod: 'cod',
      email: uniqueEmail('guest-track'),
      shippingAddress: { ...address('302001'), phone },
    });
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
    const { orderId, token } = placed.body.data.access;

    await viaShiprocket(page, ip);
    await page.goto(`/order-status#${orderId}.${token}`);
    await expect(page.getByTestId('tracking-empty')).toContainText('Once a courier collects it');

    const shipped = await shipByApi(admin.onShiprocket(), orderId);
    await trackingUpdate(ip, shipped.shipment.awb, 18, 'IN TRANSIT', '2026-12-27 09:00:00');
    await page.reload();
    const tracking = page.getByTestId('order-tracking');
    await expect(tracking.getByTestId('tracking-status')).toHaveText('On the way');
    await expect(tracking.getByTestId('tracking-awb')).toHaveText(shipped.shipment.awb);
    await expect(tracking.getByTestId('tracking-events')).toContainText('On the way');
  });
});
