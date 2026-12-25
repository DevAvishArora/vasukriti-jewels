import crypto from 'node:crypto';
import {
  test,
  expect,
  fillCart,
  adminLogin,
  createProduct,
  registerCustomer,
  signIn,
  login,
  newPassword,
  uniqueEmail,
  mailTo,
  linkInMail,
  cartInStorage,
  API_URL,
  type Page,
  type Api,
} from '../fixtures';
import { chooseAndReview } from '../helpers/checkout';

/** A valid Indian mobile number, different for each test (guest limits count orders per phone). */
const uniquePhone = () => `98${String(crypto.randomInt(0, 99999999)).padStart(8, '0')}`;

/** Fills a guest's email and the new-address form, and moves to the payment step. */
async function fillGuestDetails(page: Page, { email, phone = uniquePhone() }: { email: string; phone?: string }) {
  await page.getByLabel('Email *').fill(email);
  await page.getByLabel('Full Name *').fill('Meera Guest');
  await page.getByLabel('Phone Number *').fill(phone);
  await page.getByLabel('Address Line 1 *').fill('14 Lotus Street');
  await page.getByLabel('City *').fill('Jaipur');
  await page.getByLabel('State *').fill('Rajasthan');
  await page.getByLabel('Pincode *').fill('302001');
  await page.getByRole('button', { name: 'Continue to Payment' }).click();
}

/** A piece of the test's own, so ordering never touches the seeded stock. */
async function ownPiece(api: Api, price = 760) {
  return createProduct(api.as((await adminLogin(api)).token), { price, stock: 5 });
}

/** A guest at the review step with their own piece in the bag. */
async function guestAtReview(page: Page, context, api: Api, method: 'cod' | 'razorpay', email = uniqueEmail('guest')) {
  const product = await ownPiece(api);
  await fillCart(context, api, [{ slug: product.slug, quantity: 1 }]);
  await page.goto('/checkout');
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await fillGuestDetails(page, { email });
  await chooseAndReview(page, method);
  return { product, email };
}

/** Places the order from the review step and returns the thank-you page's order id, number and link. */
async function placeAndThank(page: Page) {
  await page.getByRole('button', { name: 'Place Order', exact: true }).click();
  await expect(page).toHaveURL(/\/thank-you\?orderId=.*guest=1#/);
  const url = new URL(page.url());
  const link = (await page.getByTestId('guest-order-link-url').innerText()).trim();
  return { orderId: url.searchParams.get('orderId') as string, orderNumber: url.searchParams.get('orderNumber') as string, link };
}

test.describe('guest checkout', () => {
  test('the checkout start offers "Continue as guest" first, and Sign in; the bag is kept', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 1 }]);
    await page.goto('/cart');
    await page.getByRole('button', { name: /Proceed to Checkout/ }).click();
    await expect(page).toHaveURL(/\/checkout$/);
    const guest = page.getByRole('button', { name: 'Continue as guest' });
    await expect(guest).toBeVisible();
    await expect(page.getByRole('region', { name: 'How would you like to check out?' }).getByRole('link', { name: 'Sign in', exact: true })).toHaveAttribute('href', '/login?redirect=%2Fcheckout');
    // The guest choice comes first in reading order
    const guestBox = await guest.boundingBox();
    const signInBox = await page.getByRole('region', { name: 'How would you like to check out?' }).getByRole('link', { name: 'Sign in', exact: true }).boundingBox();
    expect(guestBox && signInBox && (guestBox.y < signInBox.y || guestBox.x < signInBox.x)).toBeTruthy();
    expect((await cartInStorage(page)).items).toHaveLength(1);
  });

  test('a guest orders with cash on delivery: email checked, review, thank-you with a private link, an email with it, and the order page', async ({ page, context, api }) => {
    const product = await ownPiece(api, 760);
    await fillCart(context, api, [{ slug: product.slug, quantity: 1 }]);
    await page.goto('/checkout');
    await page.getByRole('button', { name: 'Continue as guest' }).click();

    // A bad email is refused on the page, as registration refuses it
    const email = uniqueEmail('guest');
    await page.getByLabel('Email *').fill('meera@');
    await page.getByLabel('Full Name *').fill('Meera Guest');
    await page.getByRole('button', { name: 'Continue to Payment' }).click();
    await expect(page.locator('#guest-email-note')).toHaveText(/valid email/);
    await expect(page.getByRole('heading', { name: 'Payment Method' })).toHaveCount(0);
    await page.getByLabel('Email *').fill('');
    await fillGuestDetails(page, { email });
    await chooseAndReview(page, 'cod');
    await expect(page.getByTestId('review-email')).toHaveText(email);
    await expect(page.getByTestId('summary-total')).toHaveText('₹839'); // ₹760 + ₹79 shipping, GST inside

    const { orderId, orderNumber, link } = await placeAndThank(page);
    await expect(page.getByText(orderNumber).first()).toBeVisible();
    expect(link).toMatch(new RegExp(`/order-status#${orderId}\\.[A-Za-z0-9_-]{43}$`));
    await expect.poll(async () => (await cartInStorage(page)).items.length).toBe(0);
    // A reload keeps the link (it is kept for this tab), and the token never reached a server URL
    await page.reload();
    await expect(page.getByTestId('guest-order-link-url')).toHaveText(link);

    // The confirmation email carries the same kind of link
    const mailed = await linkInMail(email, '/order-status#');
    expect(mailed.hash).toMatch(new RegExp(`^#${orderId}\\.`));

    // The private link opens the order: status, the piece, the delivery estimate and Buy again
    await page.getByRole('link', { name: 'View your order' }).click();
    await expect(page).toHaveURL(/\/order-status#/);
    await expect(page.getByText(`#${orderNumber}`)).toBeVisible();
    await expect(page.getByRole('heading', { name: product.name })).toBeVisible();
    await expect(page.getByTestId('order-delivery')).not.toBeEmpty();
    await expect(page.getByRole('button', { name: 'Back to Orders' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Buy again' }).click();
    await expect.poll(async () => (await cartInStorage(page)).items.length).toBe(1);

    // The order exists as a guest order, with the stock taken
    const after = await api.get(`/products/${product.slug}`);
    expect((after.body.data.product ?? after.body.data).stock).toBe(4);
  });

  test('a guest pays online: create-order and verify carry the order id and its link token, never a price', async ({ page, context, api }) => {
    await page.addInitScript(() => {
      (window as any).__razorpay = [];
      (window as any).Razorpay = function Razorpay(this: any, options: any) {
        (window as any).__razorpay.push(options);
        this.open = () =>
          setTimeout(() => options.handler({ razorpay_order_id: options.order_id, razorpay_payment_id: 'pay_e2eguest', razorpay_signature: 'sig_e2e' }), 50);
      };
    });
    await page.route(`${API_URL()}/guest/payment/verify`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { paymentStatus: 'completed' } }) })
    );
    const { email } = await guestAtReview(page, context, api, 'razorpay');
    const created = page.waitForRequest((r) => r.url().endsWith('/guest/payment/create-order'));
    const verified = page.waitForRequest((r) => r.url().endsWith('/guest/payment/verify'));
    await page.getByRole('button', { name: 'Place Order', exact: true }).click();
    const createBody = (await created).postDataJSON();
    expect(Object.keys(createBody).sort()).toEqual(['orderId', 'token']);
    expect(createBody.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const verifyBody = (await verified).postDataJSON();
    expect(verifyBody).toMatchObject({ orderId: createBody.orderId, token: createBody.token, razorpay_payment_id: 'pay_e2eguest' });
    const options = await page.evaluate(() => (window as any).__razorpay?.[0]);
    expect(options.amount).toBe((760 + 79) * 100);
    expect(options.prefill.email).toBe(email);
    const { orderId } = await placeAndThankAfterPayment(page);
    expect(orderId).toBe(createBody.orderId);
  });

  test('a guest at the order limit is told plainly, and the bag is kept', async ({ page, context, api }) => {
    const product = await ownPiece(api, 500);
    const email = uniqueEmail('limit');
    for (let i = 0; i < 3; i++) {
      const res = await api.post('/guest/orders', {
        items: [{ product: product._id, quantity: 1 }],
        email,
        shippingAddress: { fullName: 'Meera Guest', phone: uniquePhone(), addressLine1: '14 Lotus Street', city: 'Jaipur', state: 'Rajasthan', pincode: '302001' },
        paymentMethod: 'cod',
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
    }
    await fillCart(context, api, [{ slug: product.slug, quantity: 1 }]);
    await page.goto('/checkout');
    await page.getByRole('button', { name: 'Continue as guest' }).click();
    await fillGuestDetails(page, { email });
    await chooseAndReview(page, 'cod');
    await page.getByRole('button', { name: 'Place Order', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'We cannot take another order with these details right now' })).toBeVisible();
    expect((await cartInStorage(page)).items).toHaveLength(1);
  });

  test('a reload keeps the guest checkout, and "Sign in" brings a customer back to the checkout signed in', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 1 }]);
    await page.goto('/checkout');
    await page.getByRole('button', { name: 'Continue as guest' }).click();
    await expect(page.getByLabel('Email *')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Email *')).toBeVisible();

    // A new tab starts at the choice; signing in from it returns to the checkout with the account
    const session = await registerCustomer(api);
    const other = await context.newPage();
    await other.goto('/checkout');
    await other.evaluate(() => sessionStorage.clear());
    await other.reload();
    await other.getByRole('region', { name: 'How would you like to check out?' }).getByRole('link', { name: 'Sign in', exact: true }).click();
    await expect(other).toHaveURL(/\/login\?redirect=%2Fcheckout/);
    await other.getByLabel('Email Address').fill(session.email);
    await other.getByLabel('Password').fill(session.password);
    await other.getByRole('button', { name: 'Sign In' }).click();
    await expect(other).toHaveURL(/\/checkout$/);
    await expect(other.getByRole('heading', { name: 'Shipping Address' })).toBeVisible();
    await expect(other.getByLabel('Email *')).toHaveCount(0);
  });

  test('a guest creates an account from the thank-you page; the order joins it on the next sign-in', async ({ page, context, api }) => {
    const { email } = await guestAtReview(page, context, api, 'cod');
    const { orderNumber } = await placeAndThank(page);
    const offer = page.getByTestId('guest-account-offer');
    await expect(offer.getByRole('heading', { name: 'Create an account to track orders faster' })).toBeVisible();
    await expect(offer.getByLabel('Email')).toHaveValue(email);
    await expect(offer.getByLabel('Full Name')).toHaveValue('Meera Guest');
    const password = newPassword();
    await offer.getByLabel('Password', { exact: true }).fill(password);
    await offer.getByLabel('Confirm Password').fill(password);
    await offer.getByRole('button', { name: 'Create account' }).click();
    // The e2e shop marks new accounts verified (AUTO_VERIFY_EMAIL); registering alone links nothing
    await expect(page.getByTestId('guest-account-done')).toContainText(`Orders placed with ${email} join your account the next time you sign in.`);

    const session = await login(api, email, password);
    await signIn(context, session);
    await page.goto('/account/orders');
    await expect(page.getByText(orderNumber).first()).toBeVisible();
  });

  test('Find my order emails a new private link when the email and order number match, and answers the same when not', async ({ page, context, api }) => {
    const { email } = await guestAtReview(page, context, api, 'cod');
    const { orderNumber } = await placeAndThank(page);
    await expect.poll(async () => (await mailTo(email)).length).toBeGreaterThan(0);
    const before = (await mailTo(email)).length;

    await page.goto('/find-order');
    await page.getByLabel('Email').fill(uniqueEmail('stranger'));
    await page.getByLabel('Order number').fill(orderNumber);
    await page.getByRole('button', { name: 'Email me the link' }).click();
    const generic = await page.getByTestId('find-order-message').innerText();
    await page.getByRole('button', { name: 'Try another order' }).click();

    await page.getByLabel('Email').fill(email.toUpperCase());
    await page.getByLabel('Order number').fill(orderNumber.toLowerCase());
    await page.getByRole('button', { name: 'Email me the link' }).click();
    await expect(page.getByTestId('find-order-message')).toHaveText(generic);
    await expect.poll(async () => (await mailTo(email)).length).toBe(before + 1);

    const link = await linkInMail(email, '/order-status#');
    await page.goto(`${link.pathname}${link.hash}`);
    await expect(page.getByText(`#${orderNumber}`)).toBeVisible();
  });

  test('a broken or made-up order link opens nothing and offers Find my order', async ({ page }) => {
    await page.goto(`/order-status#${'a'.repeat(24)}.${'b'.repeat(43)}`);
    await expect(page.getByRole('heading', { name: 'This order link does not work' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Find my order' })).toHaveAttribute('href', '/find-order');
    await page.goto('/order-status');
    await expect(page.getByRole('heading', { name: 'This order link does not work' })).toBeVisible();
  });

  test('a guest applies a coupon in the bag, and the checkout charges it', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'charm-link-bracelet', quantity: 1 }]); // 750
    await page.goto('/cart');
    await page.getByLabel('Coupon code').fill('welcome10');
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(page.locator('div.flex.justify-between').filter({ has: page.getByText('Discount', { exact: true }) })).toContainText('-₹75');
    await page.goto('/checkout');
    await page.getByRole('button', { name: 'Continue as guest' }).click();
    await expect(page.getByTestId('summary-discount')).toHaveText('-₹75');
    await expect(page.getByTestId('summary-total')).toHaveText('₹754');
  });

  test('the shop sees a guest order as Guest, with its email, and can email the link again', async ({ page, context, api, isMobile }) => {
    test.skip(isMobile, 'the admin panel is used on a desktop');
    const product = await ownPiece(api, 640);
    const email = uniqueEmail('admin-guest');
    const placed = await api.post('/guest/orders', {
      items: [{ product: product._id, quantity: 1 }],
      email,
      shippingAddress: { fullName: 'Asha Guest', phone: uniquePhone(), addressLine1: '2 Rose Lane', city: 'Pune', state: 'Maharashtra', pincode: '411001' },
      paymentMethod: 'cod',
    });
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
    const { orderNumber, _id: orderId } = placed.body.data.order;
    await expect.poll(async () => (await mailTo(email)).length).toBe(1);

    await signIn(context, await adminLogin(api));
    await page.goto(`/admin/orders?search=${encodeURIComponent(email)}`);
    const row = page.getByRole('row').filter({ hasText: orderNumber }).or(page.locator('li, article').filter({ hasText: orderNumber })).first();
    await expect(row).toContainText('Guest');
    await expect(row).toContainText(email);
    await page.goto(`/admin/orders/${orderId}`);
    await expect(page.getByTestId('guest-order-note')).toContainText('Guest: ordered without an account');
    await page.getByRole('button', { name: 'Email the order link again' }).click();
    await expect(page.getByText('The order link was emailed to the customer')).toBeVisible();
    await expect.poll(async () => (await mailTo(email)).length).toBe(2);
  });
});

/** The thank-you page after a payment; the same as placeAndThank without pressing Place Order. */
async function placeAndThankAfterPayment(page: Page) {
  await expect(page).toHaveURL(/\/thank-you\?orderId=.*guest=1#/);
  const url = new URL(page.url());
  await expect(page.getByTestId('guest-order-link')).toBeVisible();
  return { orderId: url.searchParams.get('orderId') as string };
}
