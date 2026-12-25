import { test, expect, fillCart, cartInStorage, rupees, SETTINGS, adminLogin, createProduct, registerCustomer, signIn, type Page } from '../fixtures';

/** The amount on the same row as a summary label on the cart page ("Subtotal", "Shipping", "Total"). */
const summary = (page: Page, label: string) =>
  page.locator('div.flex.justify-between').filter({ has: page.getByText(label, { exact: true }) }).last();

/** GST already inside a GST-inclusive amount, rounded to paise as the shop does. */
const includedGst = (amount: number) => Math.round((amount - amount / (1 + SETTINGS.gstRate / 100)) * 100) / 100;
const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

test.describe('cart', () => {
  test('the empty cart offers a way back to the shop', async ({ page }) => {
    await page.goto('/cart');
    await expect(page.getByRole('heading', { name: 'Your bag is empty' })).toBeVisible();
    await page.getByRole('link', { name: 'Start Shopping' }).click();
    await expect(page).toHaveURL(/\/shop$/);
  });

  test('add from the product page, then see it in the cart', async ({ page }) => {
    await page.goto('/products/coral-beaded-bracelet');
    await page.getByRole('button', { name: 'Add to bag', exact: true }).click();
    await page.goto('/cart');
    await expect(page.getByRole('heading', { name: 'Your bag' })).toBeVisible();
    await expect(page.getByText('Coral Beaded Bracelet').first()).toBeVisible();
    await expect(summary(page, 'Subtotal')).toContainText('₹400');
  });

  test('quantity changes update every total, and stop at the stock', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'kundan-choker-necklace', quantity: 1 }]); // ₹1,500, stock 2
    await page.goto('/cart');
    await expect(summary(page, 'Subtotal')).toContainText('₹1,500');
    await expect(summary(page, 'Shipping')).toContainText(inr(SETTINGS.shippingCharge));
    const more = page.getByRole('button', { name: 'Increase quantity' }).first();
    await more.click();
    await expect(summary(page, 'Subtotal')).toContainText('₹3,000');
    // ₹3,000 is over the free-shipping threshold from Settings
    await expect(summary(page, 'Shipping')).toContainText('Free');
    await expect(summary(page, 'Total')).toContainText('₹3,000');
    await expect(more).toBeDisabled();
    await page.getByRole('button', { name: 'Decrease quantity' }).first().click();
    await expect(summary(page, 'Subtotal')).toContainText('₹1,500');
  });

  test('GST is included in the total, never added on top', async ({ page, context, api }) => {
    await fillCart(context, api, [
      { slug: 'charm-link-bracelet', quantity: 1 }, // 750
      { slug: 'adjustable-floral-ring', quantity: 2 }, // 600
    ]);
    await page.goto('/cart');
    const subtotal = 1350;
    await expect(summary(page, 'Subtotal')).toContainText(inr(subtotal));
    await expect(summary(page, 'Total')).toContainText(inr(subtotal + SETTINGS.shippingCharge));
    await expect(page.getByText(`Includes ${inr(includedGst(subtotal))} GST`)).toBeVisible();
    await expect(page.getByText(`Add ${inr(SETTINGS.freeShippingThreshold - subtotal)} more for free shipping`)).toBeVisible();
  });

  test('remove an item, then the last one', async ({ page, context, api }) => {
    await fillCart(context, api, [
      { slug: 'charm-link-bracelet', quantity: 1 },
      { slug: 'coral-beaded-bracelet', quantity: 1 },
    ]);
    await page.goto('/cart');
    // Counted in pieces, as the header's bag count and the drawer count them
    await expect(page.getByText('2 pieces', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Remove item' }).first().click();
    await expect(page.getByText('1 piece', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Remove item' }).first().click();
    await expect(page.getByRole('heading', { name: 'Your bag is empty' })).toBeVisible();
    expect((await cartInStorage(page)).items).toEqual([]);
  });

  test('the cart survives a reload and a new tab', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'layered-chain-necklace', quantity: 2 }]);
    await page.goto('/cart');
    await expect(summary(page, 'Subtotal')).toContainText('₹1,800');
    await page.reload();
    await expect(summary(page, 'Subtotal')).toContainText('₹1,800');
    const second = await context.newPage();
    await second.goto('/cart');
    await expect(summary(second, 'Subtotal')).toContainText('₹1,800');
  });

  test('a cart saved with more than the stock now holds is capped on the cart page', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'stackable-ring-set', quantity: 1 }]); // stock 1
    await page.goto('/cart');
    await expect(page.getByRole('button', { name: 'Increase quantity' }).first()).toBeDisabled();
  });

  test('the drawer lists the items with the same subtotal and the GST/shipping rules', async ({ page, context, api }) => {
    await fillCart(context, api, [
      { slug: 'charm-link-bracelet', quantity: 1 },
      { slug: 'daisy-flower-earring', quantity: 2 },
    ]);
    await page.goto('/');
    await page.getByRole('button', { name: 'Bag' }).first().click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toContainText('Charm Link Bracelet');
    await expect(drawer).toContainText('Daisy Flower Earring');
    await expect(drawer).toContainText('₹1,850');
    await expect(drawer).toContainText(`Prices include GST. Free shipping on orders of ₹2,500 or more.`);
    await expect(drawer).not.toContainText(/taxes calculated/i);
    await drawer.getByRole('button', { name: 'Increase quantity of Charm Link Bracelet' }).click();
    await expect(drawer).toContainText('₹2,600');
    await drawer.getByRole('link', { name: 'View bag' }).click();
    await expect(page).toHaveURL(/\/cart$/);
    await expect(summary(page, 'Subtotal')).toContainText('₹2,600');
    await expect(summary(page, 'Shipping')).toContainText('Free');
  });

  test('the drawer quantity stops at the stock', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'silver-hoop-earring', quantity: 1 }]); // stock 1
    await page.goto('/');
    await page.getByRole('button', { name: 'Bag' }).first().click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Increase quantity of Silver Hoop Earring' })).toBeDisabled();
  });

  test('a guest going to checkout may continue as a guest or sign in, and the cart is kept', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 1 }]);
    await page.goto('/cart');
    await page.getByRole('button', { name: /Proceed to Checkout/ }).click();
    await expect(page).toHaveURL(/\/checkout$/);
    await expect(page.getByRole('button', { name: 'Continue as guest' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'How would you like to check out?' }).getByRole('link', { name: 'Sign in', exact: true })).toHaveAttribute('href', '/login?redirect=%2Fcheckout');
    expect((await cartInStorage(page)).items).toHaveLength(1);
  });

  test('the total shown equals the shop rules: rupee amounts add up', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'ivory-pearl-drop-earring', quantity: 3 }]); // 1950
    await page.goto('/cart');
    const subtotal = rupees(await summary(page, 'Subtotal').innerText());
    const shipping = rupees((await summary(page, 'Shipping').innerText()).replace('Free', '0'));
    const total = rupees(await summary(page, 'Total').innerText());
    expect(subtotal).toBe(1950);
    expect(total).toBe(subtotal + shipping);
  });
});

/**
 * The bag is kept in the browser with each piece as it was when added. The bag page, the drawer
 * and the checkout ask the shop for today's price and stock (GET /products/bag/current).
 */
test.describe('the bag follows the shop after a piece was added', () => {
  test('a price raised since is shown, said, and is what the checkout charges', async ({ page, context, api }) => {
    const admin = api.as((await adminLogin(api)).token);
    const piece = await createProduct(admin, { price: 640, stock: 5 });
    await fillCart(context, api, [{ slug: piece.slug, quantity: 2 }]);
    expect((await admin.put(`/products/${piece._id}`, { price: 700 })).status).toBe(200);

    await page.goto('/cart');
    await expect(page.getByText(`${piece.name} now costs ₹700 (was ₹640).`)).toBeVisible();
    await expect(summary(page, 'Subtotal')).toContainText('₹1,400');
    expect((await cartInStorage(page)).items[0].price).toBe(700);
  });

  test('a discount added since lowers the bag price to what the server charges', async ({ page, context, api }) => {
    const admin = api.as((await adminLogin(api)).token);
    const piece = await createProduct(admin, { price: 1000, stock: 5 });
    await fillCart(context, api, [{ slug: piece.slug, quantity: 1 }]);
    expect((await admin.put(`/products/${piece._id}`, { discount: 20 })).status).toBe(200);
    const buyer = await registerCustomer(api);
    await signIn(context, buyer);

    await page.goto('/cart');
    await expect(summary(page, 'Subtotal')).toContainText('₹800');
    await page.getByRole('button', { name: /Proceed to Checkout/ }).click();
    await expect(page.getByTestId('summary-subtotal')).toHaveText('₹800');
    const quote = await api.as(buyer.token).post('/orders/quote', { items: [{ product: piece._id, quantity: 1 }] });
    expect(quote.body.data.subtotal).toBe(800);
  });

  test('stock that fell below the bag quantity caps it, and says so', async ({ page, context, api }) => {
    const admin = api.as((await adminLogin(api)).token);
    const piece = await createProduct(admin, { price: 640, stock: 5 });
    await fillCart(context, api, [{ slug: piece.slug, quantity: 4 }]);
    expect((await admin.patch(`/products/${piece._id}/stock`, { stockQuantity: 2 })).status).toBe(200);

    await page.goto('/cart');
    await expect(page.getByText(`Only 2 of ${piece.name} are left: your bag now holds 2.`)).toBeVisible();
    expect((await cartInStorage(page)).items[0].quantity).toBe(2);
    await expect(page.getByRole('button', { name: 'Increase quantity' })).toBeDisabled();
  });

  test('a piece sold out since stays in the bag, marked, and the checkout button waits for it to go', async ({ page, context, api }) => {
    const admin = api.as((await adminLogin(api)).token);
    const piece = await createProduct(admin, { price: 640, stock: 3 });
    await fillCart(context, api, [
      { slug: piece.slug, quantity: 1 },
      { slug: 'coral-beaded-bracelet', quantity: 1 },
    ]);
    expect((await admin.patch(`/products/${piece._id}/stock`, { stockQuantity: 0 })).status).toBe(200);

    await page.goto('/cart');
    await expect(page.getByText(`${piece.name} has sold out. Remove it to check out.`)).toBeVisible();
    const checkout = page.getByRole('button', { name: /Proceed to Checkout/ });
    await expect(checkout).toBeDisabled();
    await expect(page.getByRole('alert').filter({ hasText: 'has sold out: remove it to check out' })).toBeVisible();
    await page.getByRole('button', { name: 'Remove item' }).first().click();
    await expect(checkout).toBeEnabled();
  });

  test('a piece the shop no longer sells is taken out, and the shopper is told', async ({ page, context, api }) => {
    const admin = api.as((await adminLogin(api)).token);
    const piece = await createProduct(admin, { price: 640, stock: 3 });
    await fillCart(context, api, [
      { slug: piece.slug, quantity: 1 },
      { slug: 'coral-beaded-bracelet', quantity: 1 },
    ]);
    expect((await admin.delete(`/products/${piece._id}`)).status).toBe(200);

    await page.goto('/cart');
    await expect(page.getByText(`${piece.name} is no longer sold and was taken out of your bag.`)).toBeVisible();
    await expect(page.getByText('1 piece', { exact: true })).toBeVisible();
    expect((await cartInStorage(page)).items.map((i: { product: { slug: string } }) => i.product.slug)).toEqual(['coral-beaded-bracelet']);
  });

  test('the drawer shows today\'s price too', async ({ page, context, api }) => {
    const admin = api.as((await adminLogin(api)).token);
    const piece = await createProduct(admin, { price: 640, stock: 5 });
    await fillCart(context, api, [{ slug: piece.slug, quantity: 1 }]);
    expect((await admin.put(`/products/${piece._id}`, { price: 590 })).status).toBe(200);
    await page.goto('/about');
    await page.getByRole('button', { name: /^Bag/ }).first().click();
    await expect(page.getByRole('dialog')).toContainText('₹590');
  });

  test('when the shop cannot be reached the bag shows what was saved, and nothing is lost', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'layered-chain-necklace', quantity: 2 }]);
    await context.route('**/products/bag/current**', (route) => route.abort('internetdisconnected'));
    await page.goto('/cart');
    await expect(summary(page, 'Subtotal')).toContainText('₹1,800');
    expect((await cartInStorage(page)).items).toHaveLength(1);
  });
});

