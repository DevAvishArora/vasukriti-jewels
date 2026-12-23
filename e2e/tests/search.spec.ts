import { test, expect } from '../fixtures';

test.describe('search', () => {
  test('the header search lists matching products as you type', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Search' }).first().click();
    await page.getByPlaceholder('Search for jewelry...').fill('daisy');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Daisy Flower Earring')).toBeVisible();
    await dialog.getByText('Daisy Flower Earring').click();
    await expect(page).toHaveURL(/\/products\/daisy-flower-earring$/);
  });

  test('Enter opens the results page, which finds every match', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Search' }).first().click();
    await page.getByPlaceholder('Search for jewelry...').fill('bangle');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/search\?q=bangle$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Search Results' })).toBeVisible();
    await expect(page.getByText('3 results for "bangle"')).toBeVisible();
    for (const colourway of ['Pastel Garden', 'Ocean Sage', 'Black Pearl']) {
      await expect(page.getByRole('heading', { level: 3, name: new RegExp(colourway) })).toBeVisible();
    }
  });

  test('a search with no match says so', async ({ page }) => {
    await page.goto('/search?q=platinum%20tiara');
    await expect(page.getByRole('heading', { name: 'No products found' })).toBeVisible();
    await expect(page.locator('main a[href^="/products/"]')).toHaveCount(0);
  });

  for (const query of ['(', '((', '[a-', '*', '.*', '$where', '\\', 'a+)+$', '%', '<script>alert(1)</script>']) {
    test(`special characters are searched as text: ${query}`, async ({ page, pageErrors }) => {
      await page.goto(`/search?q=${encodeURIComponent(query)}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Search Results' })).toBeVisible();
      // Treated as literal text, nothing in the catalogue matches; never an error or every product
      await expect(page.getByRole('heading', { name: 'No products found' })).toBeVisible();
      expect(pageErrors).toEqual([]);
    });
  }

  test('search is not case sensitive and ignores surrounding spaces', async ({ page }) => {
    await page.goto(`/search?q=${encodeURIComponent('  KUNDAN ')}`);
    await expect(page.getByRole('heading', { level: 3, name: 'Kundan Choker Necklace' })).toBeVisible();
  });

  test('retired products are never found', async ({ page }) => {
    await page.goto('/search?q=filigree');
    await expect(page.getByRole('heading', { name: 'No products found' })).toBeVisible();
  });

  test('the empty search page explains what to do', async ({ page }) => {
    await page.goto('/search');
    await expect(page.getByRole('heading', { level: 1, name: 'Search for Jewelry' })).toBeVisible();
  });

  test('recent searches are remembered', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Search' }).first().click();
    await page.getByPlaceholder('Search for jewelry...').fill('hoop');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/q=hoop/);
    await page.getByRole('button', { name: 'Search' }).first().click();
    await expect(page.getByRole('dialog').getByText('hoop', { exact: true })).toBeVisible();
  });
});
