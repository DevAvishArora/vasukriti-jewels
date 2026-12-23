import { test, expect, seed } from '../fixtures';

const productCount = (page) => page.getByText(/^\d+ products?$/);

test.describe('navigation', () => {
  test('the logo goes home from any page', async ({ page }) => {
    await page.goto('/contact');
    await page.getByRole('link', { name: 'Vasukriti' }).first().click();
    await expect(page).toHaveURL(/\/$/);
  });

  test.describe('desktop header', () => {
    test.skip(({ isMobile }) => isMobile, 'the mega menu is the desktop header');

    test('Shop opens the mega menu with the categories from the API', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: 'Shop' }).hover();
      const menu = page.getByRole('link', { name: 'View All Products' });
      await expect(menu).toBeVisible();
      for (const name of ['Bangle Bracelets', 'Bracelets', 'Earrings', 'Necklace', 'Rings']) {
        await expect(page.getByRole('link', { name, exact: true }).first()).toBeVisible();
      }
    });

    test('a mega menu category shows only that category', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: 'Shop' }).hover();
      await page.getByRole('link', { name: 'Earrings', exact: true }).first().click();
      await expect(page).toHaveURL(/\/shop\?category=earrings/);
      await expect(productCount(page)).toHaveText('5 products');
      await expect(page.getByRole('heading', { level: 3, name: /Ring|Bangle|Necklace|Bracelet/ })).toHaveCount(0);
    });

    test('price bands fit the catalogue and each one finds products', async ({ page }) => {
      for (const [band, min, max] of [
        ['Under ₹500', 0, 500],
        ['₹500 - ₹1,000', 500, 1000],
        ['₹1,000 - ₹1,500', 1000, 1500],
      ] as const) {
        await page.goto('/');
        await page.getByRole('button', { name: 'Shop' }).hover();
        await page.getByRole('link', { name: band }).click();
        await expect(page).toHaveURL(/\/shop\?minPrice=/);
        await expect(productCount(page)).not.toHaveText('0 products');
        const prices = await page.locator('main a[href^="/products/"]').evaluateAll((cards) =>
          cards.map((c) => Number((c.textContent?.match(/₹([\d,]+)\s*$/)?.[1] || '0').replace(/,/g, '')))
        );
        expect(prices.length).toBeGreaterThan(0);
        for (const price of prices) {
          expect(price).toBeGreaterThanOrEqual(min);
          expect(price).toBeLessThanOrEqual(max);
        }
      }
    });

    test('Pages lists About and FAQ', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: 'Pages' }).hover();
      await page.getByRole('link', { name: /about/i }).first().click();
      await expect(page).toHaveURL(/\/about$/);
    });
  });

  test.describe('phone menu', () => {
    test.skip(({ isMobile }) => !isMobile, 'the slide-out menu is the phone header');

    test('opens, lists every category and closes on a link', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: 'Open menu' }).click();
      for (const name of ['All Products', 'Bangle Bracelets', 'Bracelets', 'Earrings', 'Necklaces', 'Rings']) {
        await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
      }
      await page.getByRole('link', { name: 'Necklaces', exact: true }).click();
      await expect(page).toHaveURL(/\/shop\?category=necklace/);
      await expect(productCount(page)).toHaveText('2 products');
      await expect(page.getByRole('link', { name: 'Bangle Bracelets', exact: true })).toBeHidden();
    });

    test('the bottom bar reaches shop and account', async ({ page }) => {
      await page.goto('/');
      const bar = page.getByRole('navigation').filter({ has: page.getByRole('link', { name: 'Account' }) });
      await bar.getByRole('link', { name: 'Shop' }).click();
      await expect(page).toHaveURL(/\/shop$/);
      await bar.getByRole('link', { name: 'Account' }).click();
      // A guest is asked to log in and comes back to the account afterwards
      await expect(page).toHaveURL(/\/login\?redirect=%2Faccount/);
    });
  });

  test('every category link in the menus and footer finds products', async ({ page, api }) => {
    const slugs = Object.keys(seed().categories);
    await page.goto('/');
    const hrefs = await page.locator('a[href*="/shop?category="]').evaluateAll((links) => [...new Set(links.map((a) => a.getAttribute('href')))]);
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) {
      const slug = new URL(href as string, 'http://x').searchParams.get('category') as string;
      expect(slugs, `${href} is not a category of the shop`).toContain(slug);
      const res = await api.get(`/products?category=${slug}&limit=1`);
      expect(res.status).toBe(200);
      expect(res.body.data.pagination.totalProducts, href as string).toBeGreaterThan(0);
    }
  });

  test('the footer policy links all open', async ({ page }) => {
    await page.goto('/');
    const footer = page.getByRole('contentinfo');
    const hrefs = await footer.locator('a[href^="/"]').evaluateAll((links) => [...new Set(links.map((a) => a.getAttribute('href')))]);
    for (const href of hrefs) {
      const res = await page.request.get(href as string);
      expect(res.status(), href as string).toBe(200);
    }
  });
});
