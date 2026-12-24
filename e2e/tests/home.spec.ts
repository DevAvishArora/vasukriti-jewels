import { test, expect, API_URL, SETTINGS } from '../fixtures';

/** Claims the owner removed (PRODUCT.md, 23 Dec 2026): they must never come back. */
const REMOVED_CLAIMS = [/4\.9\s*\/\s*5/i, /2,?500\+/, /since \d{4}/i, /three decades/i, /hallmark/i, /\bBIS\b/, /established \d{4}/i, /trusted by thousands/i, /\d[\d,]*\+ (happy )?customers/i];
/** No returns are offered: no return period or returns promise anywhere on the storefront. */
const RETURNS_PROMISES = [/easy returns/i, /\d+[- ]day returns?/i, /free returns/i, /hassle[- ]free returns/i, /return within/i, /money[- ]back/i];

const bodyText = async (page) => (await page.locator('body').innerText()).replace(/\s+/g, ' ');

test.describe('home page', () => {
  test('shows every CMS section from the database', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Free shipping on orders over ₹2,500')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Colour, made by hand' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Shop now' })).toHaveAttribute('href', '/shop');
    await expect(page.getByRole('heading', { name: 'Shop by Category' })).toBeVisible();
    for (const title of ['Handcrafted', 'Secure Payment', 'Lifetime Warranty']) {
      await expect(page.getByRole('heading', { level: 3, name: title }).first()).toBeVisible();
    }
    await expect(page.getByRole('heading', { name: 'New Arrivals' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /trending now/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Made by hand in Jaipur' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Read our story' })).toHaveAttribute('href', '/about');
    await expect(page.getByRole('heading', { name: /words we treasure/i })).toBeVisible();
  });

  test('Trending Now lists the pieces the admin flags as trending, and never retired ones', async ({ page }) => {
    await page.goto('/');
    const trending = page.locator('section').filter({ has: page.getByRole('heading', { name: /trending now/i }) });
    await expect(trending.locator('a[href^="/products/"]')).toHaveCount(3);
    const names = await trending.locator('h3').allInnerTexts();
    expect(names.sort()).toEqual(['Charm Link Bracelet', 'Cluster Disc Stud Earring', 'Enamel Segmented Bangle Ocean Sage']);
    await expect(page.getByText('Retired Filigree Ring')).toHaveCount(0);
  });

  test('shows the three occasion tiles, each with its photograph, Cloudinary photos included', async ({ page, pageErrors }) => {
    await page.goto('/');
    const section = page.locator('section[aria-labelledby="occasions-heading"]');
    await section.scrollIntoViewIfNeeded();
    for (const name of ['Festive', 'Everyday', 'Gifting']) {
      await expect(section.getByRole('link', { name: new RegExp(name) })).toBeVisible();
    }
    await expect(section.getByRole('link')).toHaveCount(3);
    const photos = section.locator('img');
    await expect(photos).toHaveCount(3);
    // Every photograph actually loaded, not just an <img> with a broken source
    await expect
      .poll(async () => photos.evaluateAll((imgs) => imgs.map((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0)))
      .toEqual([true, true, true]);
    // At least one tile goes through the Cloudinary loader, as the shop's real photos do
    const sources = await photos.evaluateAll((imgs) => imgs.map((img) => (img as HTMLImageElement).currentSrc || (img as HTMLImageElement).src));
    expect(sources.some((src) => src.startsWith('https://res.cloudinary.com/') && src.includes('/f_auto,q_auto,c_limit,w_'))).toBe(true);
    expect(pageErrors).toEqual([]);
  });

  test('makes no removed claim and no returns promise', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /words we treasure/i })).toBeVisible();
    // Load every lazy section
    await page.mouse.wheel(0, 30000);
    await expect(page.getByRole('contentinfo')).toBeVisible();
    const text = await bodyText(page);
    for (const claim of [...REMOVED_CLAIMS, ...RETURNS_PROMISES]) expect(text).not.toMatch(claim);
  });

  test('footer shows contact details from Settings and hides empty social links', async ({ page }) => {
    await page.goto('/');
    const footer = page.getByRole('contentinfo');
    await expect(footer.getByRole('link', { name: SETTINGS.phone })).toHaveAttribute('href', 'tel:+919876543210');
    await expect(footer.getByRole('link', { name: SETTINGS.email })).toHaveAttribute('href', `mailto:${SETTINGS.email}`);
    await expect(footer).toContainText('12 Artisan Lane');
    await expect(footer.getByRole('link', { name: 'Instagram' })).toHaveAttribute('href', 'https://instagram.com/vasukriti.e2e');
    for (const network of ['Facebook', 'Twitter', 'YouTube', 'Pinterest']) {
      await expect(footer.getByRole('link', { name: network })).toHaveCount(0);
    }
  });

  test('footer copyright shows the current year', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('contentinfo')).toContainText(`© ${new Date().getFullYear()} Vasukriti`);
  });

  test('arrives rendered by the server: every CMS section shows with the browser cut off from the API', async ({ page, pageErrors }) => {
    // The home page's data is read on the server, so the browser never asks the API for it and
    // cannot empty it. The empty-CMS cases (no bar, no categories, built-in story and feature)
    // are pinned by frontend/test/storefront.test.mjs, which the server and the browser share.
    await page.route(`${API_URL()}/**`, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"success":false,"message":"down"}' }));
    await page.goto('/');
    await expect(page.getByText('Free shipping on orders over ₹2,500')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Colour, made by hand' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Shop by Category' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'New Arrivals' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /trending now/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Made by hand in Jaipur' })).toBeVisible();
    await page.mouse.wheel(0, 30000);
    const text = await bodyText(page);
    for (const claim of [...REMOVED_CLAIMS, ...RETURNS_PROMISES]) expect(text).not.toMatch(claim);
    expect(pageErrors).toEqual([]);
  });

  test('still renders when the API fails', async ({ page, pageErrors }) => {
    await page.route(`${API_URL()}/**`, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"success":false,"message":"down"}' }));
    await page.goto('/');
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByRole('contentinfo')).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test('scrolling does not remove the promotional bar or make the page jump', async ({ page }) => {
    await page.goto('/');
    const bar = page.getByText('Free shipping on orders over ₹2,500');
    await expect(bar).toBeVisible();
    const heading = page.getByRole('heading', { name: 'New Arrivals' });
    await expect(heading).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 60));
    const before = await heading.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    await page.waitForTimeout(300);
    const after = await heading.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    expect(after).toBe(before);
    await expect(bar).toHaveCount(1);
  });

  test('a product card opens its product page', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: /Charm Link Bracelet/ }).first().click();
    await expect(page).toHaveURL(/\/products\/charm-link-bracelet$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Charm Link Bracelet' })).toBeVisible();
  });
});
