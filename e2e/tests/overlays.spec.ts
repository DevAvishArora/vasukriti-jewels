import { test, expect, fillCart, type Page } from '../fixtures';

/**
 * The bag drawer, search dialog and phone menu open at once: their code is fetched while the page
 * is idle, and their first opening (or a tap before the code) gets a shell of the overlay in the
 * next frame while the real one renders behind it.
 *
 * Timing is measured in the page's own clock, from the click event (what a tap delivers when the
 * finger lifts) to the first animation frame where the overlay is on screen, so Playwright's own
 * latency between pressing and releasing is not counted.
 * These tests run with motion on (as most visitors have it), not the suite's reduced motion.
 */
test.use({ reducedMotion: 'no-preference' });

/**
 * Budgets from the tap (owner-reported slowness, Dec 2026):
 *   - the overlay is in the page within 100 ms: the shop's own code answers the tap at once;
 *   - its first frame is painted within 200 ms: the browser's painting is included, and this
 *     headless browser paints without a GPU, so a first opening's first frame takes longer here
 *     than on a phone (70 to 120 ms measured, against 30 for later openings);
 *   - it is fully open within 450 ms: a 250 ms opening plus a few frames.
 */
const IN_PAGE_BUDGET_MS = 100;
const SHOW_BUDGET_MS = 200;
const OPEN_BUDGET_MS = 450;

async function markTaps(page: Page) {
  await page.addInitScript(() => {
    document.addEventListener('click', () => ((window as unknown as { __tapAt: number }).__tapAt = performance.now()), true);
  });
}

/** Waits for the page to load and go idle, so the overlays' code has been fetched. */
async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => new Promise<void>((resolve) => requestIdleCallback(() => requestIdleCallback(() => resolve()))));
  await page.waitForLoadState('networkidle');
}

/**
 * In the page, started before the tap: ms from the tap until a dialog is on screen, and until it
 * is fully open. Watching from before the tap sees a frame painted at once even if the main thread
 * is busy straight after it.
 */
function watchDialog() {
  const w = window as unknown as { __tapAt: number | null; __watching: boolean };
  w.__tapAt = null;
  return new Promise<{ inPage: number; shown: number; open: number }>((resolve, reject) => {
    let shown: number | null = null;
    let inPage: number | null = null;
    const started = performance.now();
    const observer = new MutationObserver(() => {
      if (inPage === null && w.__tapAt !== null && document.querySelector('[role="dialog"]')) inPage = performance.now() - w.__tapAt;
    });
    observer.observe(document.body, { childList: true, subtree: true });
    w.__watching = true;
    const tick = () => {
      const now = performance.now();
      const t0 = w.__tapAt;
      const el = t0 === null ? undefined : [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((d) => d.getBoundingClientRect().width > 0);
      if (el && t0 !== null) {
        const r = el.getBoundingClientRect();
        const visibleWidth = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
        const opacity = Number(getComputedStyle(el).opacity);
        if (shown === null && visibleWidth > 0 && opacity > 0.01) shown = now - t0;
        const running = el.getAnimations().some((a) => a.playState === 'running');
        if (shown !== null && visibleWidth >= Math.min(r.width, innerWidth) - 1 && opacity > 0.99 && !running) {
          w.__watching = false;
          observer.disconnect();
          resolve({ inPage: inPage ?? shown, shown, open: now - t0 });
          return;
        }
      }
      if (now - started > 15_000) reject(new Error('the dialog did not open within 15 s'));
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

/** Taps `button` and times the dialog it opens. */
async function tapAndTime(page: Page, button: ReturnType<Page['locator']>) {
  const watching = page.evaluate(watchDialog);
  await page.waitForFunction(() => (window as unknown as { __watching: boolean }).__watching === true);
  await button.click();
  return watching;
}

const bagButton = (page: Page) => page.locator('header button[aria-label^="Bag"]:visible').first();

test.describe('overlays open at once', () => {
  test('the bag drawer answers the tap within 100 ms and is open within 450 ms, every time', async ({ page, context, api }) => {
    await fillCart(context, api, [
      { slug: 'charm-link-bracelet', quantity: 1 },
      { slug: 'daisy-flower-earring', quantity: 1 },
    ]);
    await markTaps(page);
    await page.goto('/about');
    await settle(page);
    const timings = [];
    for (let i = 0; i < 3; i += 1) {
      timings.push(await tapAndTime(page, bagButton(page)));
      // The items follow at once (on the first opening the drawer renders behind its shell)
      await expect(page.getByRole('dialog')).toContainText('Charm Link Bracelet');
      await expect(page.getByRole('dialog')).not.toHaveAttribute('aria-busy');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    for (const [i, t] of timings.entries()) {
      expect(t.inPage, `opening ${i + 1}: in the page after ${Math.round(t.inPage)} ms`).toBeLessThan(IN_PAGE_BUDGET_MS);
      expect(t.shown, `opening ${i + 1}: shown after ${Math.round(t.shown)} ms`).toBeLessThan(SHOW_BUDGET_MS);
      expect(t.open, `opening ${i + 1}: fully open after ${Math.round(t.open)} ms`).toBeLessThan(OPEN_BUDGET_MS);
    }
  });

  test('the search dialog answers the tap within 100 ms', async ({ page }) => {
    await markTaps(page);
    await page.goto('/about');
    await settle(page);
    const t = await tapAndTime(page, page.locator('header button[aria-label="Search"]:visible, header button:visible:has-text("Search bangles")').first());
    expect(t.inPage, `in the page after ${Math.round(t.inPage)} ms`).toBeLessThan(IN_PAGE_BUDGET_MS);
    expect(t.shown, `shown after ${Math.round(t.shown)} ms`).toBeLessThan(SHOW_BUDGET_MS);
    expect(t.open, `fully open after ${Math.round(t.open)} ms`).toBeLessThan(OPEN_BUDGET_MS);
    await expect(page.getByRole('searchbox', { name: 'Search for jewellery' })).toBeFocused();
  });

  test('the phone menu answers the tap within 100 ms', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'the menu button is on phones only');
    await markTaps(page);
    await page.goto('/about');
    await settle(page);
    const t = await tapAndTime(page, page.getByRole('button', { name: 'Open menu' }));
    expect(t.inPage, `in the page after ${Math.round(t.inPage)} ms`).toBeLessThan(IN_PAGE_BUDGET_MS);
    expect(t.shown, `shown after ${Math.round(t.shown)} ms`).toBeLessThan(SHOW_BUDGET_MS);
    expect(t.open, `fully open after ${Math.round(t.open)} ms`).toBeLessThan(OPEN_BUDGET_MS);
  });
});

test.describe('a tap before the code has arrived', () => {
  /**
   * Data Saver on: nothing is fetched ahead, so the first tap is the first time the code is
   * asked for. Script requests made after the page has loaded are held until the test lets
   * them go, standing in for a slow phone network.
   */
  async function holdLateScripts(page: Page) {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
    });
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let holding = false;
    await page.route('**/_next/static/chunks/**', async (route) => {
      if (holding) await released;
      await route.continue();
    });
    return {
      start: () => {
        holding = true;
      },
      release: () => release(),
    };
  }

  test('the bag shows its shell at once, then the bag itself, carrying on the slide', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 2 }]);
    const scripts = await holdLateScripts(page);
    await markTaps(page);
    await page.goto('/about');
    await page.waitForLoadState('networkidle');
    scripts.start();

    const t = await tapAndTime(page, bagButton(page));
    expect(t.inPage, `shell in the page after ${Math.round(t.inPage)} ms`).toBeLessThan(IN_PAGE_BUDGET_MS);
    expect(t.shown, `shell shown after ${Math.round(t.shown)} ms`).toBeLessThan(SHOW_BUDGET_MS);
    const shell = page.getByRole('dialog', { name: 'Your bag' });
    await expect(shell).toHaveAttribute('aria-busy', 'true');
    await expect(shell).toContainText('(2 pieces)');
    // A way on even if the code never comes
    await expect(shell.getByRole('link', { name: 'View bag' })).toBeVisible();

    scripts.release();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toContainText('Coral Beaded Bracelet');
    await expect(drawer).not.toHaveAttribute('aria-busy');
    await expect(page.getByRole('dialog')).toHaveCount(1);
    // Opened in place: no slide-in is playing on the panel that replaced the shell
    expect(await drawer.evaluate((el) => el.getAnimations().filter((a) => a.playState === 'running').length)).toBe(0);

    // Closing gives focus back to the bag button, though the shell had it first
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(bagButton(page)).toBeFocused();
  });

  test('a search typed into the shell carries on in the real dialog', async ({ page }) => {
    const scripts = await holdLateScripts(page);
    await page.goto('/about');
    await page.waitForLoadState('networkidle');
    scripts.start();
    await page.locator('header button[aria-label="Search"]:visible, header button:visible:has-text("Search bangles")').first().click();
    const field = page.getByRole('searchbox', { name: 'Search for jewellery' });
    await expect(field).toBeFocused();
    await field.pressSequentially('bang');
    scripts.release();
    await expect(page.getByRole('dialog')).toContainText('Enamel Segmented Bangle');
    await expect(page.getByRole('searchbox', { name: 'Search for jewellery' })).toHaveValue('bang');
    // Typing on adds to it (the dialog's focus used to select the text, so the next key replaced it)
    await page.keyboard.type('le');
    await expect(page.getByRole('searchbox', { name: 'Search for jewellery' })).toHaveValue('bangle');
  });

  test('Enter in the search shell opens the results page', async ({ page }) => {
    const scripts = await holdLateScripts(page);
    await page.goto('/about');
    await page.waitForLoadState('networkidle');
    scripts.start();
    await page.locator('header button[aria-label="Search"]:visible, header button:visible:has-text("Search bangles")').first().click();
    await expect(page.getByRole('dialog', { name: 'Search the shop' })).toHaveAttribute('aria-busy', 'true');
    await page.getByRole('searchbox', { name: 'Search for jewellery' }).pressSequentially('hoop');
    await page.keyboard.press('Enter');
    scripts.release();
    await expect(page).toHaveURL(/\/search\?q=hoop$/);
  });

  test('the phone menu shows its shell, then the menu with the categories', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'the menu button is on phones only');
    const scripts = await holdLateScripts(page);
    await page.goto('/about');
    await page.waitForLoadState('networkidle');
    scripts.start();
    await page.getByRole('button', { name: 'Open menu' }).click();
    await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
    scripts.release();
    await expect(page.getByRole('dialog').getByRole('link', { name: 'Earrings' })).toBeVisible();
  });
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the bag drawer and the phone menu open without sliding', async ({ page, context, api, isMobile }) => {
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 1 }]);
    await page.goto('/about');
    await settle(page);
    await bagButton(page).click();
    // The first opening shows the shell, then the drawer itself: both without motion
    const shell = page.getByRole('dialog', { name: 'Your bag' });
    const drawer = page.getByRole('dialog').filter({ hasText: 'Coral Beaded Bracelet' });
    await expect(shell.or(drawer).first()).toBeVisible();
    await expect(drawer).toBeVisible();
    expect(await drawer.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    if (isMobile) {
      await page.getByRole('button', { name: 'Open menu' }).click();
      const menu = page.getByRole('dialog').filter({ has: page.getByRole('link', { name: 'Earrings' }) });
      await expect(menu).toBeVisible();
      expect(await menu.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    }
  });
});
