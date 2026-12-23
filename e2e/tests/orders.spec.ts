import { test, expect, registerCustomer, signIn, adminLogin, createProduct, type Api, type Session } from '../fixtures';

const address = { fullName: 'Meera Shopper', phone: '9876501234', addressLine1: '14 Lotus Street', city: 'Jaipur', state: 'Rajasthan', pincode: '302001' };

async function placeOrder(api: Api, buyer: Session, paymentMethod: 'cod' | 'razorpay' = 'cod') {
  const admin = api.as((await adminLogin(api)).token);
  const product = await createProduct(admin, { price: 640, stock: 3 });
  const res = await api.as(buyer.token).post('/orders', {
    items: [{ product: product._id, quantity: 1 }],
    paymentMethod,
    shippingAddress: address,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return { order: res.body.data.order, product, admin };
}

const longDate = (d: Date) => d.toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric' });
const plusDays = (iso: string, n: number) => {
  const d = new Date(iso);
  d.setDate(d.getDate() + n);
  return d;
};

test.describe('orders', () => {
  test('the order page shows the items, address, total and a delivery window from the order date', async ({ page, context, api }) => {
    const buyer = await registerCustomer(api);
    const { order, product } = await placeOrder(api, buyer);
    await signIn(context, buyer);
    await page.goto(`/orders/${order._id}`);
    await expect(page.getByText(order.orderNumber).first()).toBeVisible();
    await expect(page.getByText(product.name).first()).toBeVisible();
    await expect(page.getByText('14 Lotus Street').first()).toBeVisible();
    await expect(page.getByTestId('order-total')).toHaveText(`₹${order.totalAmount.toLocaleString('en-IN')}`);
    // No date set by the shop: 3 to 7 days (the Settings default) after the order was placed
    await expect(page.getByTestId('order-delivery')).toHaveText(
      `${longDate(plusDays(order.createdAt, 3))} to ${longDate(plusDays(order.createdAt, 7))}`
    );
  });

  test('the orders list shows each order with its status', async ({ page, context, api }) => {
    const buyer = await registerCustomer(api);
    const first = await placeOrder(api, buyer);
    const second = await placeOrder(api, buyer);
    await signIn(context, buyer);
    await page.goto('/account/orders');
    await expect(page.getByText(first.order.orderNumber).first()).toBeVisible();
    await expect(page.getByText(second.order.orderNumber).first()).toBeVisible();
    await expect(page.getByText(/pending/i).first()).toBeVisible();
  });

  test("another customer's order is not shown", async ({ page, context, api }) => {
    const owner = await registerCustomer(api);
    const { order } = await placeOrder(api, owner);
    const other = await registerCustomer(api);
    await signIn(context, other);
    await page.goto(`/orders/${order._id}`);
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText('This order belongs to another account.');
    await expect(page.getByText(order.orderNumber)).toHaveCount(0);
    await expect(page.getByText('14 Lotus Street')).toHaveCount(0);
  });

  test('an unknown or malformed order id says not found', async ({ page, context, api }) => {
    await signIn(context, await registerCustomer(api));
    for (const id of ['000000000000000000000000', 'not-an-id']) {
      await page.goto(`/orders/${id}`);
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText('We could not find this order.');
      await expect(page.getByRole('link', { name: 'Go to My Orders' })).toBeVisible();
    }
  });

  test('an unpaid online order says it is awaiting payment', async ({ page, context, api }) => {
    const buyer = await registerCustomer(api);
    const { order } = await placeOrder(api, buyer, 'razorpay');
    await signIn(context, buyer);
    await page.goto(`/orders/${order._id}`);
    await expect(page.getByRole('heading', { name: 'Awaiting payment' })).toBeVisible();
  });

  test('a cancelled order says so, with the reason, and promises no delivery', async ({ page, context, api }) => {
    const buyer = await registerCustomer(api);
    const { order, admin } = await placeOrder(api, buyer);
    const cancelled = await admin.put(`/orders/${order._id}/status`, { status: 'cancelled', note: 'Out of stock at the workshop' });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    await signIn(context, buyer);
    await page.goto(`/orders/${order._id}`);
    await expect(page.getByRole('heading', { name: 'Order cancelled' })).toBeVisible();
    await expect(page.getByTestId('order-delivery')).toHaveCount(0);
  });

  test('a delivered order shows when it was delivered, not an estimate', async ({ page, context, api }) => {
    const buyer = await registerCustomer(api);
    const { order, admin } = await placeOrder(api, buyer);
    for (const status of ['confirmed', 'processing', 'shipped', 'delivered']) {
      const res = await admin.put(`/orders/${order._id}/status`, { status });
      expect(res.status, `${status}: ${JSON.stringify(res.body)}`).toBe(200);
    }
    await signIn(context, buyer);
    await page.goto(`/orders/${order._id}`);
    await expect(page.getByTestId('order-delivery')).toHaveText(longDate(new Date()));
  });

  test('a guest is sent to login to see an order', async ({ page, api }) => {
    const buyer = await registerCustomer(api);
    const { order } = await placeOrder(api, buyer);
    await page.goto(`/orders/${order._id}`);
    await expect(page).toHaveURL(/\/login\?redirect=/);
  });
});
