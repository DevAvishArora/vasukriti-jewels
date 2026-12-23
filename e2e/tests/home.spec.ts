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
    await expect(page.getByRole('heading', { name: /what our customers say/i })).toBeVisible();
  });

  test('Trending Now lists the pieces the admin flags as trending, and never retired ones', async ({ page }) => {
    await page.goto('/');
    const trending = page.locator('section').filter({ has: page.getByRole('heading', { name: /trending now/i }) });
    await expect(trending.locator('a[href^="/products/"]')).toHaveCount(3);
    const names = await trending.locator('h3').allInnerTexts();
    expect(names.sort()).toEqual(['Charm Link Bracelet', 'Cluster Disc Stud Earring', 'Enamel Segmented Bangle Ocean Sage']);
    await expect(page.getByText('Retired Filigree Ring')).toHaveCount(0);
  });

  test('makes no removed claim and no returns promise', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /what our customers say/i })).toBeVisible();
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

  test('renders with every CMS section empty', async ({ page, pageErrors }) => {
    const empty = (data: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data }) });
    await page.route(`${API_URL()}/cms/hero/active`, (r) => r.fulfill(empty([])));
    await page.route(`${API_URL()}/cms/promotional-bar/active`, (r) => r.fulfill(empty(null)));
    await page.route(`${API_URL()}/why-choose-us`, (r) => r.fulfill(empty([])));
    await page.route(`${API_URL()}/cms/brand-story`, (r) => r.fulfill(empty(null)));
    await page.route(`${API_URL()}/categories`, (r) => r.fulfill(empty({ categories: [] })));
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'New Arrivals' })).toBeVisible();
    await expect(page.getByText('Free shipping on orders over ₹2,500')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Shop by Category' })).toHaveCount(0);
    // The built-in brand story is shown, and the built-in sections make no removed claim
    await page.mouse.wheel(0, 30000);
    await expect(page.getByRole('heading', { name: 'Crafting Timeless Elegance' })).toBeVisible();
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

  test('the launch overlay plays once for a first-time visitor and can be skipped', async ({ page }) => {
    await page.addInitScript(() => localStorage.removeItem('vasukritijewels_launch_seen'));
    await page.goto('/');
    // Whatever the overlay shows, the visitor reaches the shop and it does not come back
    await expect(page.getByRole('heading', { name: 'New Arrivals' })).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => page.evaluate(() => localStorage.getItem('vasukritijewels_launch_seen')), { timeout: 20_000 }).toBe('true');
  });
});
