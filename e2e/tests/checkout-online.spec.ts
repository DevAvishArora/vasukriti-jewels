import { test, expect, fillCart, registerCustomer, signIn, adminLogin, createProduct, API_URL, type Page } from '../fixtures';
import { fillShipping, chooseAndReview } from '../helpers/checkout';

type Mode = 'pay' | 'dismiss';

/**
 * Stands in for Razorpay Checkout: the real script is never loaded (checkout.razorpay.com is
 * blocked). `pay` answers the shop's handler with made-up ids, as Razorpay does after a payment;
 * `dismiss` closes the window as a shopper would. The options the shop passed are kept.
 */
async function fakeRazorpay(page: Page, mode: Mode) {
  await page.addInitScript((m) => {
    (window as any).__razorpay = [];
    (window as any).Razorpay = function Razorpay(this: any, options: any) {
      (window as any).__razorpay.push(options);
      this.open = () =>
        setTimeout(() => {
          if (m === 'dismiss') options.modal?.ondismiss?.();
          else options.handler({ razorpay_order_id: options.order_id, razorpay_payment_id: 'pay_e2e123', razorpay_signature: 'sig_e2e' });
        }, 50);
    };
  }, mode);
}

/** Answers POST /payment/verify the way the server does in each case. */
async function verifyAnswers(page: Page, status: 200 | 202 | 409) {
  const bodies = {
    200: { success: true, message: 'Payment verified', data: { paymentStatus: 'paid' } },
    202: { success: true, message: 'Your payment is being confirmed. We will email you when it is done.', data: { paymentStatus: 'pending' } },
    409: { success: false, message: 'This order was cancelled before the payment arrived. Your payment will be refunded.' },
  };
  await page.route(`${API_URL()}/payment/verify`, (route) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(bodies[status]) })
  );
}

/** A signed-in shopper at the review step with a piece of their own (an online order holds stock). */
async function toReview(page: Page, context, api) {
  const product = await createProduct(api.as((await adminLogin(api)).token), { price: 750, stock: 2 });
  await signIn(context, await registerCustomer(api));
  await fillCart(context, api, [{ slug: product.slug, quantity: 1 }]);
  await page.goto('/checkout');
  await fillShipping(page);
  await chooseAndReview(page, 'razorpay');
}

test.describe('checkout with online payment (Razorpay faked)', () => {
  test('create-order sends only our order id; the window gets the server amount; paid goes to thank-you', async ({ page, context, api }) => {
    await fakeRazorpay(page, 'pay');
    await verifyAnswers(page, 200);
    await toReview(page, context, api);
    const createOrder = page.waitForRequest((r) => r.url().endsWith('/payment/create-order'));
    await page.getByRole('button', { name: 'Place Order', exact: true }).click();
    const request = await createOrder;
    const body = request.postDataJSON();
    expect(Object.keys(body)).toEqual(['orderId']);
    await expect(page).toHaveURL(/\/thank-you\?orderId=/);
    const orderId = new URL(page.url()).searchParams.get('orderId');
    expect(body.orderId).toBe(orderId);
    const options = await page.evaluate(() => (window as any).__razorpay?.[0]);
    expect(options.order_id).toMatch(/^order_e2e/);
    expect(options.amount).toBe((750 + 79) * 100); // paise, from the server's order total
    expect(options.key).toBe('rzp_test_e2edummykey');
  });

  test('a pending (202) verification says the payment is being confirmed', async ({ page, context, api }) => {
    await fakeRazorpay(page, 'pay');
    await verifyAnswers(page, 202);
    await toReview(page, context, api);
    await page.getByRole('button', { name: 'Place Order', exact: true }).click();
    await expect(page).toHaveURL(/\/thank-you\?.*payment=pending/);
    await expect(page.getByText(/being confirmed/i).first()).toBeVisible();
  });

  test('a cancelled order (409) shows the refund message and opens the order', async ({ page, context, api }) => {
    await fakeRazorpay(page, 'pay');
    await verifyAnswers(page, 409);
    await toReview(page, context, api);
    await page.getByRole('button', { name: 'Place Order', exact: true }).click();
    await expect(page.getByText('This order was cancelled before the payment arrived. Your payment will be refunded.')).toBeVisible();
    await expect(page).toHaveURL(/\/orders\/[a-f0-9]{24}$/);
  });

  test('closing the payment window keeps the order and offers Pay Now, without a second order', async ({ page, context, api }) => {
    await fakeRazorpay(page, 'dismiss');
    await toReview(page, context, api);
    let ordersCreated = 0;
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url() === `${API_URL()}/orders`) ordersCreated += 1;
    });
    await page.getByRole('button', { name: 'Place Order', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: /Payment was not completed\. Order .+ is held for 30 minutes/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pay Now' })).toBeEnabled();
    await page.getByRole('button', { name: 'Pay Now' }).click();
    await expect(page.getByRole('alert').filter({ hasText: /Payment was not completed/ })).toBeVisible();
    expect(ordersCreated).toBe(1);
  });

  test('a failed verification says so and keeps the order payable', async ({ page, context, api }) => {
    await fakeRazorpay(page, 'pay');
    await page.route(`${API_URL()}/payment/verify`, (route) =>
      route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'Payment verification failed' }) })
    );
    await toReview(page, context, api);
    await page.getByRole('button', { name: 'Place Order', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: /Payment verification failed.*held for 30 minutes/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pay Now' })).toBeVisible();
  });

  test('the real Razorpay script is never requested', async ({ page, context, api }) => {
    await fakeRazorpay(page, 'pay');
    await verifyAnswers(page, 200);
    const external: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('razorpay.com')) external.push(r.url());
    });
    await toReview(page, context, api);
    await page.getByRole('button', { name: 'Place Order', exact: true }).click();
    await expect(page).toHaveURL(/\/thank-you/);
    expect(external).toEqual([]);
  });
});
