import { test, expect, registerCustomer, signIn, adminLogin, createProduct } from '../fixtures';
import { fillShipping, chooseAndReview } from '../helpers/checkout';

/**
 * The Emerald Darbar storefront: content shows with and without motion, the 3D moment never
 * loads before it is wanted (and falls back to the photographs), and the main journey works
 * end to end through the redesigned pages. The suite runs with reduced motion; tests that need
 * motion turn it back on for their page.
 */

const hero = (page) => page.locator('section').filter({ has: page.getByRole('heading', { level: 1 }) }).first();

/** Every image in `scope` has loaded (natural width above zero). */
const imagesLoaded = (scope) =>
  scope.locator('img').evaluateAll((imgs: HTMLImageElement[]) => imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0));

test.describe('reduced motion', () => {
  test('the home page shows every section, the hero keeps its photographs and no 3D loads', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Colour, made by hand' })).toBeVisible();
    await expect(hero(page).locator('[data-stage="photo"] img').first()).toBeVisible();
    await expect.poll(() => imagesLoaded(hero(page).locator('[data-stage]'))).toBe(true);
    // Attention that would start the 3D stage on a capable device with motion on
    await page.mouse.move(900, 400);
    await page.mouse.wheel(0, 400);
    for (const name of [/shop by category/i, /trending now/i, /new arrivals/i, /shop by budget/i, /words we treasure/i]) {
      await expect(page.getByRole('heading', { name }).first()).toBeVisible();
    }
    await page.waitForTimeout(1000);
    await expect(page.locator('canvas')).toHaveCount(0);
    // three.js was never loaded (it marks the page with window.__THREE__ when it is)
    expect(await page.evaluate(() => '__THREE__' in window)).toBe(false);
  });

  test('the product gallery offers no 3D view, only the photographs', async ({ page }) => {
    await page.goto('/products/daisy-flower-earring');
    await expect(page.getByRole('img', { name: 'Daisy Flower Earring - Image 1' })).toBeVisible();
    await expect(page.getByRole('button', { name: /turn in 3d/i })).toHaveCount(0);
  });
});

test.describe('with motion', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('scroll reveals never leave content hidden', async ({ page }) => {
    await page.goto('/');
    const testimonials = page.getByRole('list', { name: 'Customer testimonials' });
    await testimonials.scrollIntoViewIfNeeded();
    // Once in view, the revealed list is fully opaque
    await expect.poll(() => testimonials.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0.95);
    const budget = page.getByRole('link', { name: 'Under ₹600' });
    await budget.scrollIntoViewIfNeeded();
    await expect(budget).toBeVisible();
  });

  test('3D falls back to the photographs on a device that cannot draw it', async ({ page }) => {
    // A two-core phone: below the bar for the 3D stage
    await page.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 2 }));
    await page.goto('/');
    await page.mouse.move(900, 400);
    await page.mouse.move(950, 420);
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(1500);
    await expect(page.locator('canvas')).toHaveCount(0);
    expect(await page.evaluate(() => '__THREE__' in window)).toBe(false);
    await expect(hero(page).locator('[data-stage="photo"]')).toBeVisible();
    await expect.poll(() => imagesLoaded(hero(page).locator('[data-stage]'))).toBe(true);
  });

  test('on a capable device the 3D stage loads only after the visitor shows attention', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 });
      Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 });
    });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    // Nothing of three.js is fetched, and no canvas drawn, before any attention
    await expect(page.locator('canvas')).toHaveCount(0);
    expect(await page.evaluate(() => '__THREE__' in window)).toBe(false);

    const webgl = await page.evaluate(() => {
      const c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl'));
    });
    test.skip(!webgl, 'this browser has no WebGL: the photographs stay, as checked above');

    // Attention: the pointer moves over the hero (desktop), or the page scrolls a little (phone)
    await page.mouse.move(1000, 420);
    await page.mouse.move(1040, 440);
    await page.evaluate(() => window.scrollBy(0, 40));
    await expect(page.locator('canvas')).toHaveCount(1, { timeout: 20_000 });
    expect(await page.evaluate(() => '__THREE__' in window)).toBe(true);
    // The photographs stay in the page under the canvas, for assistive technology and as a fallback
    await expect(hero(page).locator('img').first()).toBeAttached();
  });
});

test.describe('redesigned journeys', () => {
  test('a category medallion on the home page opens the shop filtered to it', async ({ page }) => {
    await page.goto('/');
    const categories = page.locator('section').filter({ has: page.getByRole('heading', { name: /shop by category/i }) });
    await categories.getByRole('link', { name: 'Earrings' }).click();
    await expect(page).toHaveURL(/\/shop\?category=earrings$/);
    await expect(page.getByText(/^\d+ products?$/)).toHaveText('5 products');
  });

  test('a colourway swatch opens the same design in another colour', async ({ page }) => {
    await page.goto('/products/enamel-segmented-bangle-pastel-garden');
    await expect(page.getByText('Colourway:')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Pastel Garden', exact: true })).toHaveAttribute('aria-current', 'page');
    await page.getByRole('link', { name: 'Ocean Sage', exact: true }).click();
    await expect(page).toHaveURL(/\/products\/enamel-segmented-bangle-ocean-sage$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Enamel Segmented Bangle Ocean Sage' })).toBeVisible();
    // The sold-out colour says so in its name
    await expect(page.getByRole('link', { name: 'Black Pearl, out of stock', exact: true })).toBeVisible();
  });

  test('browse, add to bag and check out with cash on delivery, all through the pages', async ({ page, context, api }) => {
    const admin = api.as((await adminLogin(api)).token);
    const product = await createProduct(admin, { price: 760, stock: 2 });
    await signIn(context, await registerCustomer(api));

    // Find the piece with the header search, open it and add it to the bag
    await page.goto('/');
    await page.getByRole('button', { name: 'Search' }).first().click();
    await page.getByPlaceholder('Search for jewelry...').fill(product.name);
    await page.getByRole('dialog').getByRole('link', { name: new RegExp(product.name) }).click();
    await expect(page.getByRole('heading', { level: 1, name: product.name })).toBeVisible();
    await page.getByRole('button', { name: 'Add to bag', exact: true }).click();

    // The bag drawer shows it, with the GST note, and leads to the bag page and checkout
    await page.getByRole('button', { name: /^Bag, 1 item/ }).first().click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByRole('link', { name: product.name })).toBeVisible();
    await expect(drawer).toContainText('Prices include GST.');
    await drawer.getByRole('link', { name: 'View bag' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Your bag' })).toBeVisible();
    await page.getByRole('button', { name: /Proceed to Checkout/ }).click();

    await expect(page).toHaveURL(/\/checkout$/);
    await fillShipping(page);
    await chooseAndReview(page, 'cod');
    await expect(page.getByTestId('summary-total')).toHaveText('₹839'); // ₹760 + ₹79 shipping, GST inside
    await page.getByRole('button', { name: 'Place Order', exact: true }).click();
    await expect(page).toHaveURL(/\/thank-you\?orderId=/);
    await expect(page.getByRole('heading', { level: 1, name: /thank you/i })).toBeVisible();
    await expect(page.getByRole('link', { name: 'View Order Details' })).toBeVisible();
  });
});
