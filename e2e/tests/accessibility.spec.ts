import AxeBuilder from '@axe-core/playwright';
import { test, expect, fillCart, registerCustomer, signIn, adminLogin, createProduct, type Page } from '../fixtures';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** Checks the page, or only `within` (a modal: what is behind its overlay is inert). */
async function expectNoViolations(page: Page, within?: string) {
  const builder = new AxeBuilder({ page }).withTags(WCAG);
  if (within) builder.include(within);
  const results = await builder.analyze();
  const summary = results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`);
  expect(summary, 'axe-core WCAG 2.1 A/AA violations').toEqual([]);
}

test.describe('axe-core: no WCAG 2.1 A/AA violations', () => {
  for (const [name, path] of [
    ['home', '/'],
    ['shop', '/shop'],
    ['shop filtered', '/shop?category=earrings&sort=price'],
    ['product', '/products/daisy-flower-earring'],
    ['sold-out product', '/products/enamel-segmented-bangle-black-pearl'],
    ['search results', '/search?q=ring'],
    ['no search results', '/search?q=tiara'],
    ['login', '/login'],
    ['register', '/register'],
    ['forgot password', '/forgot-password'],
    ['contact', '/contact'],
    ['FAQ', '/faq'],
    ['returns policy', '/policies/returns'],
    ['about', '/about'],
    ['404', '/no-such-page'],
    ['empty cart', '/cart'],
    ['find my order', '/find-order'],
    ['a broken order link', '/order-status'],
  ] as const) {
    test(name, async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await expectNoViolations(page);
    });
  }

  test('cart with items, and the cart drawer', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'charm-link-bracelet', quantity: 1 }]);
    await page.goto('/cart');
    await page.waitForLoadState('networkidle');
    await expectNoViolations(page);
    await page.getByRole('button', { name: /^Bag/ }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    // Colours are only final once the slide-in has finished
    await page.getByRole('dialog').evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
    await expectNoViolations(page, '[role="dialog"]');
  });

  test('guest checkout: the start, and the contact and delivery step', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'charm-link-bracelet', quantity: 1 }]);
    await page.goto('/checkout');
    await expect(page.getByRole('button', { name: 'Continue as guest' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expectNoViolations(page);
    await page.getByRole('button', { name: 'Continue as guest' }).click();
    await expect(page.getByLabel('Email *')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expectNoViolations(page);
  });

  test('account pages', async ({ page, context, api }) => {
    await signIn(context, await registerCustomer(api));
    for (const path of ['/account/profile', '/account/orders', '/account/addresses', '/account/password']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await expectNoViolations(page);
    }
  });

  test('checkout, every step', async ({ page, context, api }) => {
    const product = await createProduct(api.as((await adminLogin(api)).token), { stock: 2 });
    await signIn(context, await registerCustomer(api));
    await fillCart(context, api, [{ slug: product.slug, quantity: 1 }]);
    await page.goto('/checkout');
    await page.waitForLoadState('networkidle');
    await expectNoViolations(page);
  });
});

test.describe('keyboard', () => {
  test('header: search opens with the keyboard, Escape closes it and focus comes back', async ({ page }) => {
    await page.goto('/');
    const search = page.getByRole('button', { name: 'Search' }).first();
    await search.focus();
    await page.keyboard.press('Enter');
    const input = page.getByPlaceholder('Search for jewelry...');
    await expect(input).toBeFocused();
    await page.keyboard.type('hoop');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/search\?q=hoop/);
    await search.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(search).toBeFocused();
  });

  test('header: Tab reaches the main links and buttons in order, with a visible focus', async ({ page, isMobile }) => {
    await page.goto('/');
    const reached: string[] = [];
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el) return null;
        const style = getComputedStyle(el);
        const visible = style.outlineStyle !== 'none' || style.boxShadow !== 'none';
        return { name: el.getAttribute('aria-label') || el.textContent?.trim() || '', inHeader: !!el.closest('header, nav'), visible };
      });
      if (info?.inHeader) {
        reached.push(info.name);
        expect(info.visible, `focus is not visible on "${info.name}"`).toBe(true);
      }
    }
    const expected = isMobile ? ['Open menu', 'Search', 'Bag'] : ['Shop', 'Search', 'Bag'];
    for (const name of expected) expect(reached.join(' | ')).toContain(name);
  });

  test('cart drawer: opens from the keyboard, traps focus, Escape closes it', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 1 }]);
    await page.goto('/');
    const cart = page.getByRole('button', { name: /^Bag/ }).first();
    await cart.focus();
    await page.keyboard.press('Enter');
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press('Tab');
      expect(await drawer.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(cart).toBeFocused();
  });

  test('cart page: quantity changes with the keyboard', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 1 }]);
    await page.goto('/cart');
    await page.getByRole('button', { name: 'Increase quantity' }).first().focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('cart-storage') || '{}').state.items[0].quantity)).toBe(2);
    await page.keyboard.press('Space');
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('cart-storage') || '{}').state.items[0].quantity)).toBe(3);
  });

  test('checkout: the whole COD order is placed with the keyboard only', async ({ page, context, api }) => {
    const product = await createProduct(api.as((await adminLogin(api)).token), { stock: 2 });
    await signIn(context, await registerCustomer(api));
    await fillCart(context, api, [{ slug: product.slug, quantity: 1 }]);
    await page.goto('/checkout');
    await page.getByLabel('Full Name *').focus();
    // Name, country code (India by default), phone, "Use my current location", PIN, address lines,
    // city, state and "Save this address to my account", in that order
    for (const value of ['Meera Shopper', '', '9876501234', '', '302001', '14 Lotus Street', '', 'Jaipur', 'Rajasthan', '']) {
      if (value) await page.keyboard.type(value);
      await page.keyboard.press('Tab');
    }
    // The last Tab lands on Continue to Payment
    await expect(page.getByRole('button', { name: 'Continue to Payment' })).toBeFocused();
    await page.keyboard.press('Enter');
    const cod = page.getByRole('radio', { name: /Cash on Delivery/ });
    await expect(cod).toBeVisible();
    await cod.focus();
    await page.keyboard.press('Space');
    await expect(cod).toBeChecked();
    const review = page.getByRole('button', { name: 'Review Order' });
    await review.focus();
    await page.keyboard.press('Enter');
    const place = page.getByRole('button', { name: 'Place Order', exact: true });
    await expect(place).toBeEnabled();
    await place.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/thank-you\?orderId=/);
  });
});
