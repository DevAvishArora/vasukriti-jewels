import { test, expect, seed, fillCart, registerCustomer, signIn, adminLogin, createProduct, rupees, type Api, type Session } from '../fixtures';
import { fillShipping, chooseAndReview } from '../helpers/checkout';

const quoteFor = async (api: Api, session: Session, items: { product: string; quantity: number }[], couponCode?: string) => {
  const res = await api.as(session.token).post('/orders/quote', { items, couponCode });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data;
};

test.describe('checkout with cash on delivery', () => {
  test('totals equal the server quote; the order is placed, listed and takes the stock', async ({ page, context, api }) => {
    const admin = api.as((await adminLogin(api)).token);
    const product = await createProduct(admin, { price: 900, stock: 3 });
    const session = await registerCustomer(api);
    await signIn(context, session);
    await fillCart(context, api, [{ slug: product.slug, quantity: 2 }]);

    await page.goto('/checkout');
    await fillShipping(page);
    // No method is chosen for the shopper
    await expect(page.getByRole('button', { name: 'Review Order' })).toBeDisabled();
    await chooseAndReview(page, 'cod');

    const quote = await quoteFor(api, session, [{ product: product._id, quantity: 2 }]);
    expect(quote.totalAmount).toBe(1800 + 79); // GST is inside the price, shipping below ₹2,500
    await expect(page.getByTestId('summary-total')).toHaveText(`₹${quote.totalAmount.toLocaleString('en-IN')}`);
    await expect(page.getByTestId('summary-shipping')).toContainText('79');
    await expect(page.getByTestId('summary-gst')).toHaveText(`Includes ₹${quote.tax.toLocaleString('en-IN')} GST`);

    await page.getByRole('button', { name: 'Place Order', exact: true }).click();
    await expect(page).toHaveURL(/\/thank-you\?orderId=/);
    const url = new URL(page.url());
    const orderId = url.searchParams.get('orderId') as string;
    const orderNumber = url.searchParams.get('orderNumber') as string;
    await expect(page.getByText(orderNumber).first()).toBeVisible();
    // The cart is emptied
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('cart-storage') || '{}').state.items.length)).toBe(0);

    // Stock taken from the database
    const after = await api.get(`/products/${product.slug}`);
    expect((after.body.data.product ?? after.body.data).stock).toBe(1);

    // The order is in the account, with the server's total
    await page.goto('/account/orders');
    await expect(page.getByText(orderNumber).first()).toBeVisible();
    await page.goto(`/orders/${orderId}`);
    await expect(page.getByTestId('order-total')).toHaveText(new RegExp(`₹${quote.totalAmount.toLocaleString('en-IN')}`));
    await expect(page.getByTestId('order-gst')).toContainText('GST');
    const order = (await api.as(session.token).get(`/orders/${orderId}`)).body.data.order;
    expect(order.paymentMethod).toBe('cod');
    expect(order.totalAmount).toBe(quote.totalAmount);
    expect(order.totalAmount).toBe(order.subtotal - order.discount + order.shippingCharge);
  });

  test('a coupon applied in the cart is charged at checkout', async ({ page, context, api }) => {
    const session = await registerCustomer(api);
    await signIn(context, session);
    await fillCart(context, api, [{ slug: 'cluster-disc-stud-earring', quantity: 1 }], 'WELCOME10'); // 850
    await page.goto('/checkout');
    await fillShipping(page);
    await chooseAndReview(page, 'cod');
    const { products } = seed();
    const quote = await quoteFor(api, session, [{ product: products['ER-CD'].id, quantity: 1 }], 'WELCOME10');
    expect(quote.discount).toBe(85);
    await expect(page.getByTestId('summary-discount')).toHaveText('-₹85');
    await expect(page.getByTestId('summary-total')).toHaveText(`₹${quote.totalAmount.toLocaleString('en-IN')}`);
  });

  test('the second buyer of the last piece is told it has gone, and cannot order it', async ({ browser, page, context, api }) => {
    const admin = api.as((await adminLogin(api)).token);
    const product = await createProduct(admin, { price: 640, stock: 1 });

    // Buyer B fills a cart while the piece is still there
    const buyerB = await registerCustomer(api);
    await signIn(context, buyerB);
    await fillCart(context, api, [{ slug: product.slug, quantity: 1 }]);

    // Buyer A buys it first
    const buyerA = await registerCustomer(api);
    const placed = await api.as(buyerA.token).post('/orders', {
      items: [{ product: product._id, quantity: 1 }],
      paymentMethod: 'cod',
      shippingAddress: { fullName: 'Asha A', phone: '9876500001', addressLine1: '1 First Street', city: 'Pune', state: 'MH', pincode: '411001' },
    });
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);

    await page.goto('/checkout');
    // The bag learns the piece is gone and says so at the top, with a way out
    const notice = page.getByRole('alert').filter({ hasText: 'A piece in your bag has sold out' });
    await expect(notice).toContainText(product.name);
    await expect(notice.getByRole('button', { name: `Remove ${product.name}` })).toBeVisible();
    await fillShipping(page);
    await chooseAndReview(page, 'cod');
    await expect(page.getByRole('button', { name: 'Place Order', exact: true })).toBeDisabled();
    // "Try again" is not offered for a refusal that would only repeat itself
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    // Removing it empties the bag, and the shopper is taken back to it
    await notice.getByRole('button', { name: `Remove ${product.name}` }).click();
    await expect(page).toHaveURL(/\/cart$/);
    void browser;
  });

  test('a saved address can be chosen with the keyboard', async ({ page, context, api }) => {
    const session = await registerCustomer(api);
    const added = await api.as(session.token).post('/addresses', {
      label: 'home',
      fullName: 'Meera Shopper',
      phone: '9876501234',
      addressLine1: '22 Saved Road',
      city: 'Jaipur',
      state: 'Rajasthan',
      pincode: '302001',
      isDefault: true,
    });
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    const me = await api.as(session.token).get('/auth/me');
    await signIn(context, { ...session, user: me.body.data.user });
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 1 }]);
    await page.goto('/checkout');
    const saved = page.getByRole('radio', { name: /22 Saved Road/ });
    await saved.focus();
    await page.keyboard.press('Enter');
    await expect(saved).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('button', { name: 'Continue to Payment' }).click();
    await chooseAndReview(page, 'cod');
    await expect(page.getByText('22 Saved Road')).toBeVisible();
  });

  test('an address saved after the site loaded is offered at checkout, with no blank form', async ({ page, context, api }) => {
    const session = await registerCustomer(api);
    await signIn(context, session);
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 1 }]);
    // The site loads (and keeps a copy of the account) before the address exists
    await page.goto('/cart');
    await expect(page.getByRole('button', { name: /Proceed to Checkout/ })).toBeVisible();
    const added = await api.as(session.token).post('/addresses', {
      label: 'home',
      fullName: 'Late Saver',
      phone: '9876505678',
      addressLine1: '7 Fresh Lane',
      city: 'Udaipur',
      state: 'Rajasthan',
      pincode: '313001',
      isDefault: true,
    });
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    // Moving within the site keeps that copy: checkout must read the addresses itself
    await page.getByRole('button', { name: /Proceed to Checkout/ }).click();
    await expect(page).toHaveURL(/\/checkout$/);
    await expect(page.getByRole('radio', { name: /7 Fresh Lane/ })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByLabel('Full Name *')).toHaveCount(0);
  });

  test('an empty cart cannot check out', async ({ page, context, api }) => {
    await signIn(context, await registerCustomer(api));
    await page.goto('/checkout');
    await expect(page).toHaveURL(/\/cart$/);
  });

  test('the shipping form refuses a bad phone and pincode', async ({ page, context, api }) => {
    await signIn(context, await registerCustomer(api));
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 1 }]);
    await page.goto('/checkout');
    await page.getByLabel('Full Name *').fill('Meera');
    await page.getByLabel('Phone Number *').fill('123');
    await page.getByLabel('Address Line 1 *').fill('14 Lotus Street');
    await page.getByLabel('City *').fill('Jaipur');
    await page.getByLabel('State *').fill('Rajasthan');
    await page.getByLabel('Pincode *').fill('12');
    await page.getByRole('button', { name: 'Continue to Payment' }).click();
    await expect(page.getByRole('button', { name: 'Review Order' })).toHaveCount(0);
    await expect(page.getByText('Please enter a valid 10-digit mobile number')).toBeVisible();
    await expect(page.getByText(/valid.*pincode|pincode.*6/i).first()).toBeVisible();
  });

  test('the order total on the thank-you page adds up', async ({ page, context, api }) => {
    const product = await createProduct(api.as((await adminLogin(api)).token), { price: 300, stock: 2 });
    const session = await registerCustomer(api);
    await signIn(context, session);
    await fillCart(context, api, [{ slug: product.slug, quantity: 1 }]);
    await page.goto('/checkout');
    await fillShipping(page);
    await chooseAndReview(page, 'cod');
    const total = rupees(await page.getByTestId('summary-total').innerText());
    expect(total).toBe(300 + 79);
    await page.getByRole('button', { name: 'Place Order', exact: true }).click();
    await expect(page).toHaveURL(/\/thank-you/);
  });
});

test.describe('checkout: back button, double taps and a slow or unreachable shop', () => {
  /** Orders this customer has, read from the API. */
  const ordersOf = async (api: Api, session: Session) => {
    const res = await api.as(session.token).get('/orders/my-orders');
    return (res.body.data.orders ?? res.body.data) as unknown[];
  };

  test('the back button steps back through the checkout, keeping what was typed', async ({ page, context, api }) => {
    await signIn(context, await registerCustomer(api));
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 1 }]);
    await page.goto('/cart');
    await page.getByRole('button', { name: /Proceed to Checkout/ }).click();
    await expect(page).toHaveURL(/\/checkout$/);
    await fillShipping(page);
    await chooseAndReview(page, 'cod');
    await expect(page).toHaveURL(/\/checkout\?step=review$/);

    await page.goBack();
    await expect(page.getByRole('button', { name: 'Review Order' })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('button', { name: 'Continue to Payment' })).toBeVisible();
    await expect(page.getByLabel('City *')).toHaveValue('Jaipur');
    await page.goForward();
    await expect(page.getByRole('button', { name: 'Review Order' })).toBeVisible();
    // The page's own Back goes to the step before, and from the first step back to the bag
    await page.getByRole('button', { name: 'Back', exact: true }).first().click();
    await expect(page.getByRole('button', { name: 'Continue to Payment' })).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).first().click();
    await expect(page).toHaveURL(/\/cart$/);
  });

  test('a reload in the middle of the checkout starts again at the address, with the bag kept', async ({ page, context, api }) => {
    await signIn(context, await registerCustomer(api));
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 1 }]);
    await page.goto('/checkout');
    await fillShipping(page);
    await expect(page).toHaveURL(/step=payment/);
    await page.reload();
    await expect(page).toHaveURL(/\/checkout$/);
    await expect(page.getByRole('button', { name: 'Continue to Payment' })).toBeVisible();
  });

  test('a double tap on Place Order places one order', async ({ page, context, api }) => {
    const product = await createProduct(api.as((await adminLogin(api)).token), { price: 300, stock: 5 });
    const session = await registerCustomer(api);
    await signIn(context, session);
    await fillCart(context, api, [{ slug: product.slug, quantity: 1 }]);
    // The order request is slowed, so the second tap lands while the first is still in flight
    await context.route('**/api/orders', async (route) => {
      if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 800));
      await route.continue();
    });
    await page.goto('/checkout');
    await fillShipping(page);
    await chooseAndReview(page, 'cod');
    await page.getByRole('button', { name: 'Place Order', exact: true }).dblclick();
    await expect(page).toHaveURL(/\/thank-you/);
    expect(await ordersOf(api, session)).toHaveLength(1);
  });

  test('when the shop cannot be reached, the order fails with a clear message and the bag is kept', async ({ page, context, api }) => {
    const session = await registerCustomer(api);
    await signIn(context, session);
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 2 }]);
    await page.goto('/checkout');
    await fillShipping(page);
    await chooseAndReview(page, 'cod');
    await context.route('**/api/orders', (route) => (route.request().method() === 'POST' ? route.abort('internetdisconnected') : route.continue()));
    await page.getByRole('button', { name: 'Place Order', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Could not reach the server. Check your connection and try again.' })).toBeVisible();
    await expect(page).toHaveURL(/\/checkout/);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cart-storage') || '{}').state.items[0].quantity)).toBe(2);
    expect(await page.evaluate(() => !!localStorage.getItem('token'))).toBe(true);
    // Once it is back, the same button places the order
    await context.unroute('**/api/orders');
    await page.getByRole('button', { name: 'Place Order', exact: true }).click();
    await expect(page).toHaveURL(/\/thank-you/);
    expect(await ordersOf(api, session)).toHaveLength(1);
  });

  test('a server fault (500) says so and keeps the bag', async ({ page, context, api }) => {
    await signIn(context, await registerCustomer(api));
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 1 }]);
    await page.goto('/checkout');
    await fillShipping(page);
    await chooseAndReview(page, 'cod');
    await context.route('**/api/orders', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'Something went wrong on our side. Please try again.' }) })
        : route.continue()
    );
    await page.getByRole('button', { name: 'Place Order', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Something went wrong on our side. Please try again.' })).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cart-storage') || '{}').state.items)).toHaveLength(1);
    expect(await page.evaluate(() => !!localStorage.getItem('token'))).toBe(true);
  });

  test('a slow order says it is still going, then completes', async ({ page, context, api }) => {
    await signIn(context, await registerCustomer(api));
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 1 }]);
    await context.route('**/api/orders', async (route) => {
      if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 8000));
      await route.continue();
    });
    await page.goto('/checkout');
    await fillShipping(page);
    await chooseAndReview(page, 'cod');
    await page.getByRole('button', { name: 'Place Order', exact: true }).click();
    await expect(page.getByRole('button', { name: /Placing Order/ })).toBeDisabled();
    await expect(page.getByRole('status').filter({ hasText: 'Still placing your order' })).toBeVisible({ timeout: 8000 });
    await expect(page).toHaveURL(/\/thank-you/, { timeout: 15_000 });
  });

  test('when the total cannot be worked out, the shopper can try again; ordering waits for it', async ({ page, context, api }) => {
    await signIn(context, await registerCustomer(api));
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 1 }]);
    let down = true;
    await context.route('**/api/orders/quote', (route) => (down ? route.abort('internetdisconnected') : route.continue()));
    await page.goto('/checkout');
    await expect(page.getByTestId('summary-quote-error')).toContainText('Could not reach the server');
    await fillShipping(page);
    await chooseAndReview(page, 'cod');
    await expect(page.getByRole('button', { name: 'Place Order', exact: true })).toBeDisabled();
    down = false;
    await page.getByRole('alert').filter({ hasText: 'Could not reach the server' }).getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('summary-quote-error')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Place Order', exact: true })).toBeEnabled();
  });

  test('a shopper whose email is not verified is asked to verify before ordering', async ({ page, context, api }) => {
    const session = await registerCustomer(api);
    await signIn(context, { ...session, user: { ...session.user, isVerified: false } });
    // The stored session says unverified; /auth/me answers the same
    await context.route('**/api/auth/me', async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      body.data.user.isVerified = false;
      await route.fulfill({ response: res, json: body });
    });
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 1 }]);
    await page.goto('/checkout');
    await expect(page.getByRole('heading', { name: 'Email Verification Required' })).toBeVisible();
    await fillShipping(page);
    await chooseAndReview(page, 'cod');
    await expect(page.getByRole('button', { name: /Email Verification Required/ })).toBeDisabled();
  });
});

