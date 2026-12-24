import { test, expect, API_URL, seed, type Page } from '../fixtures';

const count = (page: Page) => page.getByText(/^\d+ products?$/);
const cards = (page: Page) => page.locator('main a[href^="/products/"]');
const cardNames = (page: Page) => cards(page).locator('h3').allInnerTexts();
const cardPrices = async (page: Page) =>
  (await cards(page).evaluateAll((els) => els.map((c) => c.textContent?.match(/₹([\d,]+)/)?.[1] || ''))).map((p) =>
    Number(p.replace(/,/g, ''))
  );

/** The filter panel: the sidebar on desktop, a sheet opened from "Filters" on a phone. */
async function filters(page: Page, isMobile: boolean) {
  if (isMobile) {
    await page.getByRole('button', { name: /^Filters/ }).click();
    return page.getByRole('dialog');
  }
  return page.getByRole('complementary');
}

/**
 * Runs check(total) with the API's product total, unless a parallel test created a product
 * while the page loaded (then the page cannot be compared, and the check is skipped).
 */
async function withStableTotal(api, load: () => Promise<void>, check: (total: number) => Promise<void>) {
  const total = async () => (await api.get('/products?limit=1')).body.data.pagination.totalProducts as number;
  const before = await total();
  await load();
  if ((await total()) === before) await check(before);
}

test.describe('shop', () => {
  test('lists every active product, 12 to a page, with the API total', async ({ page, api }) => {
    await withStableTotal(
      api,
      async () => {
        await page.goto('/shop');
        await expect(cards(page)).toHaveCount(12);
      },
      (total) => expect(count(page)).toHaveText(`${total} products`)
    );
    await expect(page.getByText('Retired Filigree Ring')).toHaveCount(0);
  });

  test('pagination shows the rest and Previous/Next follow the page', async ({ page }) => {
    await page.goto('/shop?sort=name');
    await expect(cards(page)).toHaveCount(12);
    const first = await cardNames(page);
    await expect(page.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByRole('button', { name: 'Previous' })).toBeEnabled();
    await expect.poll(async () => (await cardNames(page))[0]).not.toBe(first[0]);
    const second = await cardNames(page);
    expect(second.filter((n) => first.includes(n))).toEqual([]);
    await page.getByRole('button', { name: '1', exact: true }).click();
    await expect.poll(async () => (await cardNames(page))[0]).toBe(first[0]);
  });

  test('one category from the URL ticks its box and filters', async ({ page, isMobile }) => {
    await page.goto('/shop?category=bangle-bracelets');
    await expect(count(page)).toHaveText('3 products');
    for (const name of await cardNames(page)) expect(name).toMatch(/Bangle/);
    const panel = await filters(page, isMobile);
    await expect(panel.getByRole('checkbox', { name: 'Bangle Bracelets' })).toBeChecked();
  });

  test('two categories show both and nothing else', async ({ page, isMobile }) => {
    await page.goto('/shop');
    const panel = await filters(page, isMobile);
    await panel.getByRole('checkbox', { name: 'Necklace' }).click();
    await panel.getByRole('checkbox', { name: 'Rings', exact: true }).click();
    if (isMobile) await page.keyboard.press('Escape');
    await expect(count(page)).toHaveText(/^\d+ products$/);
    const names = await cardNames(page);
    expect(names.length).toBeGreaterThanOrEqual(5);
    for (const name of names) expect(name).toMatch(/Necklace|Ring/);
    expect(names.some((n) => /Earring/.test(n))).toBe(false);
  });

  test('unticking the last category shows everything again', async ({ page, isMobile, api }) => {
    await page.goto('/shop?category=necklace');
    await expect(count(page)).toHaveText('2 products');
    const panel = await filters(page, isMobile);
    await withStableTotal(
      api,
      async () => {
        await panel.getByRole('checkbox', { name: 'Necklace' }).click();
        if (isMobile) await page.keyboard.press('Escape');
        await expect(count(page)).not.toHaveText('2 products');
      },
      (total) => expect(count(page)).toHaveText(`${total} products`)
    );
  });

  for (const [label, sort, check] of [
    ['Price: Low to High', 'price', (p: number[]) => p.every((v, i) => i === 0 || p[i - 1] <= v)],
    ['Price: High to Low', '-price', (p: number[]) => p.every((v, i) => i === 0 || p[i - 1] >= v)],
  ] as const) {
    test(`sort ${label}`, async ({ page }) => {
      await page.goto('/shop?category=earrings');
      await expect(count(page)).toHaveText('5 products');
      await page.getByRole('combobox').click();
      await page.getByRole('option', { name: label }).click();
      await expect.poll(async () => check(await cardPrices(page)), { message: `prices not sorted by ${sort}` }).toBe(true);
    });
  }

  test('sort by name, from the URL', async ({ page }) => {
    await page.goto('/shop?category=earrings&sort=name');
    await expect(count(page)).toHaveText('5 products');
    await expect(cards(page)).toHaveCount(5);
    const names = await cardNames(page);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    await expect(page.getByRole('combobox')).toHaveText(/Name: A to Z/i);
  });

  test('price filter from the URL keeps every card inside the range', async ({ page }) => {
    await page.goto('/shop?minPrice=500&maxPrice=900');
    await expect(count(page)).not.toHaveText('0 products');
    for (const price of await cardPrices(page)) {
      expect(price).toBeGreaterThanOrEqual(500);
      expect(price).toBeLessThanOrEqual(900);
    }
    await expect(page.getByText('₹500 - ₹900')).toBeVisible();
  });

  test('the phone filter badge counts a price filter too', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'the badge is on the phone filter button');
    await page.goto('/shop?minPrice=500&maxPrice=900');
    await expect(page.getByRole('button', { name: /^Filters/ })).toHaveText(/Filters\s*1$/);
  });

  test('a filter with no match shows the empty state, and Clear All Filters recovers', async ({ page }) => {
    await page.goto('/shop?category=necklace&maxPrice=100');
    await expect(page.getByRole('heading', { name: 'No products found' })).toBeVisible();
    await expect(count(page)).toHaveText('0 products');
    await page.getByRole('button', { name: 'Clear All Filters' }).click();
    await expect(cards(page).first()).toBeVisible();
  });

  test('one product is "1 product", not "1 products"', async ({ page }) => {
    await page.goto('/shop?category=necklace&minPrice=1200');
    await expect(count(page)).toHaveText('1 product');
  });

  test('an unknown category or sort does not break the shop', async ({ page }) => {
    await page.goto('/shop?category=no-such-category&sort=__proto__');
    await expect(page.getByRole('heading', { level: 1, name: 'Shop' })).toBeVisible();
    await expect(page.getByRole('combobox')).toHaveText(/Newest First/i);
  });

  test('when the API fails the shop says so instead of "No products found"', async ({ page }) => {
    // The first page arrives rendered by the server (whose API reads the browser cannot fail),
    // so the failure is the browser's next load: a change of sort
    await page.goto('/shop');
    await expect(cards(page).first()).toBeVisible();
    await page.route(`${API_URL()}/products?**`, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"success":false}' }));
    await page.getByRole('combobox', { name: 'Sort products' }).click();
    await page.getByRole('option', { name: 'Price: Low to High' }).click();
    await expect(page.getByRole('alert').filter({ hasText: /could not load/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'No products found' })).toHaveCount(0);
    await page.unroute(`${API_URL()}/products?**`);
    await page.getByRole('button', { name: /try again/i }).click();
    await expect(cards(page).first()).toBeVisible();
  });

  test('a card adds to the cart without opening the product', async ({ page }) => {
    await page.goto('/shop?category=necklace');
    // The bag button sits beside the product link (not inside it), in the card's <article>
    const card = page.locator('main article').filter({ has: page.locator('a[href^="/products/"]', { hasText: 'Layered Chain Necklace' }) });
    await card.getByRole('button', { name: /^Add to bag/ }).click();
    await expect(page).toHaveURL(/\/shop/);
    await expect
      .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('cart-storage') || '{}').state?.items?.length ?? 0))
      .toBe(1);
  });

  test('the seeded categories are all offered as filters', async ({ page, isMobile }) => {
    await page.goto('/shop');
    const panel = await filters(page, isMobile);
    for (const slug of Object.keys(seed().categories)) {
      const name = { 'bangle-bracelets': 'Bangle Bracelets', bracelets: 'Bracelets', earrings: 'Earrings', necklace: 'Necklace', rings: 'Rings' }[slug];
      await expect(panel.getByRole('checkbox', { name, exact: true })).toBeVisible();
    }
  });
});
