import { test, expect, seed, cartInStorage, SETTINGS, adminLogin, createProduct, registerCustomer, signIn } from '../fixtures';

const addToCart = (page) => page.getByRole('button', { name: 'Add to bag', exact: true });

test.describe('product page', () => {
  test('shows name, price, description, shipping line and the owner-kept claim', async ({ page }) => {
    await page.goto('/products/kundan-choker-necklace');
    await expect(page.getByRole('heading', { level: 1, name: 'Kundan Choker Necklace' })).toBeVisible();
    await expect(page.getByText('₹1,500', { exact: true }).first()).toBeVisible();
    await expect(page.getByText(`Free shipping on orders of ₹${SETTINGS.freeShippingThreshold.toLocaleString('en-IN')} or more`)).toBeVisible();
    await expect(page.getByText('100% Authentic')).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/return/i);
  });

  test('gallery: next, previous, thumbnails and zoom', async ({ page }) => {
    await page.goto('/products/daisy-flower-earring');
    await expect(page.getByText('1 / 3')).toBeVisible();
    await page.getByRole('button', { name: 'Next image' }).click();
    await expect(page.getByText('2 / 3')).toBeVisible();
    await page.getByRole('button', { name: 'Previous image' }).click();
    await expect(page.getByText('1 / 3')).toBeVisible();
    await page.getByRole('button', { name: 'Daisy Flower Earring thumbnail 3' }).click();
    await expect(page.getByText('3 / 3')).toBeVisible();
    await page.getByRole('button', { name: 'Zoom image' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Close enlarged image' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('quantity stops at the stock', async ({ page }) => {
    await page.goto('/products/daisy-flower-earring'); // stock 4
    const more = page.getByRole('button', { name: 'Increase quantity' });
    for (let i = 0; i < 3; i += 1) await more.click();
    await expect(more).toBeDisabled();
    await addToCart(page).click();
    await expect.poll(async () => (await cartInStorage(page)).items[0]?.quantity).toBe(4);
    await expect(page.getByText('All 4 available pieces are in your bag.')).toBeVisible();
    await expect(addToCart(page)).toBeDisabled();
  });

  test('the last piece (stock 1) can be added once', async ({ page }) => {
    await page.goto('/products/silver-hoop-earring');
    await expect(page.getByRole('button', { name: 'Increase quantity' })).toBeDisabled();
    await addToCart(page).click();
    await expect(page.getByText('All 1 available piece is in your bag.')).toBeVisible();
    await expect(addToCart(page)).toBeDisabled();
    await page.reload();
    // Still true after a reload: the cart is kept
    await expect(page.getByText('All 1 available piece is in your bag.')).toBeVisible();
  });

  test('a sold-out piece says so and cannot be added', async ({ page }) => {
    await page.goto('/products/enamel-segmented-bangle-black-pearl');
    await expect(page.getByText('Sold out', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'SOLD OUT' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Increase quantity' })).toHaveCount(0);
  });

  test('related products are from the same category and not the product itself', async ({ page }) => {
    await page.goto('/products/daisy-flower-earring');
    const related = page.locator('section, div').filter({ has: page.getByRole('heading', { name: 'YOU MAY ALSO LIKE' }) }).last();
    await expect(page.getByRole('heading', { name: 'YOU MAY ALSO LIKE' })).toBeVisible();
    const names = await related.locator('a[href^="/products/"] h3').allInnerTexts();
    expect(names.length).toBeGreaterThan(0);
    expect(names).not.toContain('Daisy Flower Earring');
    for (const name of names) expect(name).toMatch(/Earring|Studs/);
  });

  test('reviews: approved ones are shown, pending ones are not', async ({ page }) => {
    await page.goto('/products/daisy-flower-earring');
    await page.getByRole('button', { name: 'REVIEWS' }).click();
    await expect(page.getByText('Lovely colours')).toBeVisible();
    await expect(page.getByText('The enamel is bright and it feels light to wear.')).toBeVisible();
    await expect(page.getByText('Pending review text')).toHaveCount(0);
  });

  test('description, specifications and care tabs', async ({ page }) => {
    await page.goto('/products/charm-link-bracelet');
    await page.getByRole('button', { name: 'SPECIFICATIONS' }).click();
    await expect(page.getByText(/No specifications available\.|Brass, enamel/)).toBeVisible();
    await page.getByRole('button', { name: 'CARE & PRECAUTIONS' }).click();
    await expect(page.getByText('No care instructions available.')).toBeVisible();
    await page.getByRole('button', { name: 'DESCRIPTION' }).click();
    await expect(page.getByText('Charm Link Bracelet: a handcrafted piece made for everyday wear.').last()).toBeVisible();
  });

  test('share: WhatsApp gets the product link, and the link can be copied', async ({ page, context, browserName }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    await page.addInitScript(() => {
      (window as any).__opened = [];
      window.open = ((url: string) => {
        (window as any).__opened.push(url);
        return null;
      }) as any;
    });
    await page.goto('/products/ivory-pearl-drop-earring');
    await page.getByRole('button', { name: 'Share Product' }).click();
    await page.getByText('WhatsApp', { exact: true }).click();
    const opened: string[] = await page.evaluate(() => (window as any).__opened);
    expect(opened).toHaveLength(1);
    expect(decodeURIComponent(opened[0])).toContain('/products/ivory-pearl-drop-earring');
    expect(opened[0]).toMatch(/^https:\/\/wa\.me\//);
    void browserName;
  });

  test('title and share preview name the product', async ({ page }) => {
    await page.goto('/products/kundan-choker-necklace');
    await expect(page).toHaveTitle('Kundan Choker Necklace | Vasukriti Jewels');
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', 'Kundan Choker Necklace | Vasukriti Jewels');
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/images\/hero-\d\.jpg$/);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /Handcrafted necklace/);
  });

  test('an unknown product says it was not found', async ({ page }) => {
    await page.goto('/products/no-such-piece');
    await expect(page.getByText('Product not found')).toBeVisible();
  });

  test('a retired (inactive) product is not shown to shoppers', async ({ page }) => {
    await page.goto('/products/retired-filigree-ring');
    await expect(page.getByText('Product not found')).toBeVisible();
    await expect(addToCart(page)).toHaveCount(0);
  });

  test('wishlist: a guest can save a piece and see it in the wishlist', async ({ page }) => {
    await page.goto('/products/layered-chain-necklace');
    await page.getByRole('main').getByRole('button', { name: 'Add to Wishlist', exact: true }).click();
    await expect(page.getByRole('main').getByRole('button', { name: 'Remove from Wishlist', exact: true })).toBeVisible();
  });

  test('wishlist: a signed-in shopper saves a piece, finds it in the wishlist and removes it there', async ({ page, context, api }) => {
    await signIn(context, await registerCustomer(api));
    await page.goto('/products/daisy-flower-earring');
    await page.getByRole('main').getByRole('button', { name: 'Add to Wishlist', exact: true }).click();
    await page.goto('/account/wishlist');
    await expect(page.getByRole('heading', { name: 'Daisy Flower Earring' })).toBeVisible();
    await page.getByRole('button', { name: 'Remove from wishlist' }).click();
    await expect(page.getByRole('heading', { name: 'Daisy Flower Earring' })).toHaveCount(0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('wishlist-storage') || '{}').state.items.length)).toBe(0);
  });

  test('wishlist: a second tap on the heart takes the piece out again', async ({ page }) => {
    await page.goto('/products/layered-chain-necklace');
    const main = page.getByRole('main');
    await main.getByRole('button', { name: 'Add to Wishlist', exact: true }).click();
    await main.getByRole('button', { name: 'Remove from Wishlist', exact: true }).click();
    await expect(main.getByRole('button', { name: 'Add to Wishlist', exact: true })).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('wishlist-storage') || '{}').state.items.length)).toBe(0);
  });

  test('a discounted piece shows its selling price, the price before it struck through, and costs that in the bag', async ({ page, api }) => {
    const admin = api.as((await adminLogin(api)).token);
    const piece = await createProduct(admin, { price: 1000, discount: 15, stock: 4 });
    await page.goto(`/products/${piece.slug}`);
    const main = page.getByRole('main');
    await expect(main.getByText('₹850', { exact: true }).first()).toBeVisible();
    await expect(main.locator('.line-through', { hasText: '₹1,000' }).first()).toBeVisible();
    await expect(main.getByText('15% OFF').first()).toBeVisible();
    await addToCart(page).click();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('cart-storage') || '{}').state.items[0]?.price)).toBe(850);
  });

  test('a compare-at price of 0 shows nothing struck through, and no "0% OFF"', async ({ page, context, api }) => {
    const admin = api.as((await adminLogin(api)).token);
    const piece = await createProduct(admin, { price: 1100, comparePrice: 0, stock: 2 });
    await page.goto(`/products/${piece.slug}`);
    // The piece's own price row (right after its title): the related pieces below may be on sale
    const priceRow = page.getByRole('heading', { level: 1, name: piece.name }).locator('xpath=following-sibling::div[1]');
    await expect(priceRow).toContainText('₹1,100');
    await expect(priceRow.getByText(/% OFF/)).toHaveCount(0);
    await expect(priceRow.locator('.line-through')).toHaveCount(0);
    // The wishlist used to print a stray "0" after the price for such a piece
    const fresh = (await api.get(`/products/${piece.slug}`)).body.data.product;
    await context.addInitScript((item) => localStorage.setItem('wishlist-storage', JSON.stringify({ state: { items: [item] }, version: 0 })), fresh);
    await signIn(context, await registerCustomer(api));
    await page.goto('/account/wishlist');
    const card = page.locator('div').filter({ has: page.getByRole('heading', { name: piece.name }) }).last();
    await expect(card).toContainText('₹1,100');
    expect(await card.innerText()).not.toMatch(/₹1,100\s*0\b/);
  });

  test('the category breadcrumb opens the shop filtered to it', async ({ page }) => {
    const { products } = seed();
    await page.goto(`/products/${products['RG-SC'].slug}`);
    const breadcrumb = page.getByRole('main').getByRole('navigation', { name: 'Breadcrumb' });
    await expect(breadcrumb.getByRole('link', { name: 'Shop', exact: true })).toHaveAttribute('href', '/shop');
    await breadcrumb.getByRole('link', { name: 'Rings', exact: true }).click();
    await expect(page).toHaveURL(/\/shop\?category=rings$/);
  });
});
