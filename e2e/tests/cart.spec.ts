import { test, expect, fillCart, cartInStorage, rupees, SETTINGS, type Page } from '../fixtures';

/** The amount on the same row as a summary label on the cart page ("Subtotal", "Shipping", "Total"). */
const summary = (page: Page, label: string) =>
  page.locator('div.flex.justify-between').filter({ has: page.getByText(label, { exact: true }) }).last();

/** GST already inside a GST-inclusive amount, rounded to paise as the shop does. */
const includedGst = (amount: number) => Math.round((amount - amount / (1 + SETTINGS.gstRate / 100)) * 100) / 100;
const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

test.describe('cart', () => {
  test('the empty cart offers a way back to the shop', async ({ page }) => {
    await page.goto('/cart');
    await expect(page.getByRole('heading', { name: 'Your cart is empty' })).toBeVisible();
    await page.getByRole('link', { name: 'Start Shopping' }).click();
    await expect(page).toHaveURL(/\/shop$/);
  });

  test('add from the product page, then see it in the cart', async ({ page }) => {
    await page.goto('/products/coral-beaded-bracelet');
    await page.getByRole('button', { name: 'ADD TO CART', exact: true }).click();
    await page.goto('/cart');
    await expect(page.getByRole('heading', { name: 'Shopping Cart' })).toBeVisible();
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
    await expect(page.getByText('2 items')).toBeVisible();
    await page.getByRole('button', { name: 'Remove item' }).first().click();
    await expect(page.getByText('1 item', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Remove item' }).first().click();
    await expect(page.getByRole('heading', { name: 'Your cart is empty' })).toBeVisible();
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
    await page.getByRole('button', { name: 'Cart' }).first().click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toContainText('Charm Link Bracelet');
    await expect(drawer).toContainText('Daisy Flower Earring');
    await expect(drawer).toContainText('₹1,850');
    await expect(drawer).toContainText(`Prices include GST. Free shipping on orders of ₹2,500 or more.`);
    await expect(drawer).not.toContainText(/taxes calculated/i);
    await drawer.getByRole('button', { name: 'Increase quantity of Charm Link Bracelet' }).click();
    await expect(drawer).toContainText('₹2,600');
    await drawer.getByRole('link', { name: 'View Cart' }).click();
    await expect(page).toHaveURL(/\/cart$/);
    await expect(summary(page, 'Subtotal')).toContainText('₹2,600');
    await expect(summary(page, 'Shipping')).toContainText('Free');
  });

  test('the drawer quantity stops at the stock', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'silver-hoop-earring', quantity: 1 }]); // stock 1
    await page.goto('/');
    await page.getByRole('button', { name: 'Cart' }).first().click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Increase quantity of Silver Hoop Earring' })).toBeDisabled();
  });

  test('a guest going to checkout is asked to log in and the cart is kept', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 1 }]);
    await page.goto('/cart');
    await page.getByRole('button', { name: /Proceed to Checkout/ }).click();
    await expect(page).toHaveURL(/\/login\?redirect=%2Fcheckout/);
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
