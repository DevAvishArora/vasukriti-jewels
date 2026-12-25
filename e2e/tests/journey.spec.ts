import { test, expect, registerCustomer, signIn, fillCart, cartInStorage, adminLogin, createProduct, API_URL, type Page, type BrowserContext } from '../fixtures';

/**
 * The shopping journey fixes of the UX pass:
 *   - "Added to your bag": the confirmation after every add, with the bag and checkout one tap away;
 *   - on a phone the product page's buy bar and the bag's checkout bar;
 *   - the full-screen photo viewer (fits the screen, no page scroll, zoom by click, wheel,
 *     double-tap and pinch, swipe, keyboard, focus trapped and returned);
 *   - phone numbers with a country code (+91 by default), email checks, PIN code autofill and
 *     "use my current location" (the shop's location API is stubbed in the browser; the backend
 *     never reaches India Post or OpenStreetMap in tests);
 *   - nothing wider than the screen at 360, 390, 412 and 430 px.
 */

const panel = (page: Page) => page.getByTestId('added-to-bag');

test.describe('added to your bag', () => {
  test('adding on the product page confirms with the piece, the bag and a way to it, and stays', async ({ page }) => {
    await page.goto('/products/coral-beaded-bracelet');
    // Delivery dates from the window in Settings (3 to 7 days), next to the button
    await expect(page.getByTestId('delivery-estimate')).toContainText(/usually delivered \w{3}, \d{1,2} \w{3} – \w{3}, \d{1,2} \w{3}/);
    await page.getByRole('button', { name: 'Add to bag', exact: true }).click();
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByRole('heading', { name: 'Added to your bag' })).toBeVisible();
    await expect(panel(page)).toContainText('Coral Beaded Bracelet');
    await expect(panel(page)).toContainText('1 × ₹400');
    await expect(panel(page)).toContainText('Your bag: 1 piece');
    await expect(panel(page)).toContainText('Add ₹2,100 more for free shipping');
    // Persistent: still there after a toast would have faded
    await page.waitForTimeout(4500);
    await expect(panel(page)).toBeVisible();
    // View bag opens the drawer with the piece in it, and the panel goes
    await panel(page).getByRole('button', { name: 'View bag' }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByRole('link', { name: 'Coral Beaded Bracelet' })).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
  });

  test('a second add counts up; Escape closes it; it never takes focus', async ({ page }) => {
    await page.goto('/products/coral-beaded-bracelet');
    const add = page.getByRole('button', { name: 'Add to bag', exact: true });
    await add.click();
    await expect(panel(page)).toContainText('Your bag: 1 piece');
    await expect(add).toBeFocused();
    await add.click();
    await expect(panel(page)).toContainText('Your bag: 2 pieces');
    await expect(panel(page)).toContainText('₹800');
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    expect((await cartInStorage(page)).items[0].quantity).toBe(2);
  });

  test('Checkout goes straight to checkout (a guest may carry on as a guest or sign in)', async ({ page }) => {
    await page.goto('/products/coral-beaded-bracelet');
    await page.getByRole('button', { name: 'Add to bag', exact: true }).click();
    await panel(page).getByRole('link', { name: 'Checkout' }).click();
    await expect(page).toHaveURL(/\/checkout$/);
    await expect(page.getByRole('button', { name: 'Continue as guest' })).toBeVisible();
  });

  test('adding from a card in the shop confirms the same way, and moving on closes it', async ({ page }) => {
    // The category's page: pieces other tests create are newest and fill the shop's first page
    await page.goto('/shop?category=bracelets');
    const card = page.locator('article').filter({ hasText: 'Charm Link Bracelet' });
    await card.getByRole('button', { name: /^Add to bag/ }).click();
    await expect(panel(page)).toContainText('Charm Link Bracelet');
    await page.getByRole('link', { name: /Coral Beaded Bracelet/ }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Coral Beaded Bracelet' })).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
  });

  test('when stock stops the add, the shopper is told and the panel says how many', async ({ page }) => {
    await page.goto('/products/silver-hoop-earring'); // stock 1
    await page.getByRole('button', { name: 'Add to bag', exact: true }).click();
    await expect(panel(page)).toContainText('Your bag: 1 piece');
    await expect(page.getByText('All 1 available piece is in your bag.')).toBeVisible();
  });
});

test.describe('after ordering', () => {
  test('the thank-you page gives the expected delivery dates', async ({ page, context, api }) => {
    await signIn(context, await registerCustomer(api));
    await page.goto('/thank-you?orderId=abc123&orderNumber=VJ-TEST');
    await expect(page.getByTestId('thank-you-delivery')).toContainText(/Usually delivered \w{3}, \d{1,2} \w{3}/);
  });

  test('Buy again puts an order\'s pieces back in the bag at today\'s price and opens it', async ({ page, context, api }) => {
    const admin = api.as((await adminLogin(api)).token);
    const piece = await createProduct(admin, { price: 640, stock: 5 });
    const buyer = await registerCustomer(api);
    const placed = await api.as(buyer.token).post('/orders', {
      items: [{ product: piece._id, quantity: 2 }],
      paymentMethod: 'cod',
      shippingAddress: { fullName: 'Meera Shopper', phone: '9876501234', addressLine1: '14 Lotus Street', city: 'Jaipur', state: 'Rajasthan', pincode: '302001' },
    });
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
    // Stored as E.164 and shown for reading
    expect(placed.body.data.order.shippingAddress.phone).toBe('+919876501234');
    expect((await admin.put(`/products/${piece._id}`, { price: 600 })).status).toBe(200);
    await signIn(context, buyer);
    await page.goto(`/orders/${placed.body.data.order._id}`);
    await expect(page.getByText('+91 98765 01234')).toBeVisible();
    await page.getByRole('button', { name: 'Buy again' }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByRole('link', { name: piece.name })).toBeVisible();
    await expect(drawer).toContainText('₹1,200');
    const bag = await cartInStorage(page);
    expect(bag.items).toHaveLength(1);
    expect(bag.items[0].quantity).toBe(2);
  });

  test('Buy again says so when a piece has sold out since', async ({ page, context, api }) => {
    const admin = api.as((await adminLogin(api)).token);
    const piece = await createProduct(admin, { price: 640, stock: 1 });
    const buyer = await registerCustomer(api);
    const placed = await api.as(buyer.token).post('/orders', {
      items: [{ product: piece._id, quantity: 1 }],
      paymentMethod: 'cod',
      shippingAddress: { fullName: 'Meera Shopper', phone: '9876501234', addressLine1: '14 Lotus Street', city: 'Jaipur', state: 'Rajasthan', pincode: '302001' },
    });
    expect(placed.status).toBe(201);
    await signIn(context, buyer);
    await page.goto(`/orders/${placed.body.data.order._id}`);
    await page.getByRole('button', { name: 'Buy again' }).click();
    await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'These pieces are not available right now' })).toBeVisible();
    expect((await cartInStorage(page)).items).toHaveLength(0);
  });
});

test.describe('phone bars', () => {
  test.beforeEach(({ isMobile }) => test.skip(!isMobile, 'the bars are on phones'));

  test('the product page keeps price and Add to bag at the foot of the screen, in the bottom bar\'s place', async ({ page }) => {
    await page.goto('/products/charm-link-bracelet');
    const bar = page.getByTestId('buy-bar');
    await expect(bar).toBeVisible();
    await expect(bar).toContainText('₹750');
    const box = (await bar.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(Math.round(box.y + box.height)).toBe(viewport.height);
    // The bottom navigation gives way to it
    await expect(page.getByRole('navigation', { name: 'Quick links' })).toBeHidden();
    // Still there after scrolling to the reviews
    await page.mouse.wheel(0, 2000);
    await expect(bar.getByRole('button', { name: 'Add to bag', exact: true })).toBeInViewport();
    // The confirmation sits above it, not on it
    await bar.getByRole('button', { name: 'Add to bag', exact: true }).click();
    const confirm = (await panel(page).boundingBox())!;
    expect(confirm.y + confirm.height).toBeLessThanOrEqual(box.y);
  });

  test('the bag shows the total and Checkout at the foot of the screen', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 2 }]);
    await page.goto('/cart');
    const bar = page.getByTestId('checkout-bar');
    await expect(bar).toContainText('₹879'); // ₹800 + ₹79 shipping
    await bar.getByRole('button', { name: /Proceed to Checkout/ }).click();
    await expect(page).toHaveURL(/\/login|\/checkout/);
  });
});

test.describe('full-screen photos', () => {
  const viewer = (page: Page) => page.getByTestId('image-viewer');
  const stage = (page: Page) => page.getByTestId('image-viewer-stage');
  const scale = async (page: Page) => Number(await stage(page).getAttribute('data-scale'));

  test('the photo fits the screen and the page behind cannot scroll', async ({ page }) => {
    await page.goto('/products/daisy-flower-earring');
    await page.getByRole('button', { name: 'Zoom image' }).click();
    await expect(viewer(page)).toBeVisible();
    const viewport = page.viewportSize()!;
    const box = (await viewer(page).boundingBox())!;
    expect(box.x).toBe(0);
    expect(box.y).toBe(0);
    expect(Math.round(box.width)).toBe(viewport.width);
    expect(Math.round(box.height)).toBe(viewport.height);
    const img = viewer(page).getByRole('img', { name: /Daisy Flower Earring - Image 1, enlarged/ });
    const imgBox = (await img.boundingBox())!;
    expect(imgBox.y).toBeGreaterThanOrEqual(0);
    expect(imgBox.y + imgBox.height).toBeLessThanOrEqual(viewport.height);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
    const before = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, 800);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
    // Nothing slides for a visitor who asks for reduced motion (the suite runs that way)
    const duration = await stage(page).locator('div').first().evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(duration).toBe('0s');
  });

  test('keyboard: focus starts on Close and stays inside, arrows change photo, + zooms, Escape returns focus', async ({ page }) => {
    await page.goto('/products/daisy-flower-earring');
    const opener = page.getByRole('button', { name: 'Zoom image' });
    await opener.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Close enlarged image' })).toBeFocused();
    await expect(viewer(page)).toContainText('1 / 3');
    await page.keyboard.press('ArrowRight');
    await expect(viewer(page)).toContainText('2 / 3');
    await page.keyboard.press('+');
    await expect.poll(() => scale(page)).toBeGreaterThan(1);
    await page.keyboard.press('0');
    await expect.poll(() => scale(page)).toBe(1);
    // Tab cycles through the viewer's buttons only
    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="image-viewer"]'))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(viewer(page)).toHaveCount(0);
    await expect(opener).toBeFocused();
    // The gallery shows the photo the viewer was on
    await expect(page.getByText('2 / 3')).toBeVisible();
  });

  test('desktop: a click on the photo opens it; a click zooms in at that spot, the wheel zooms, a click fits again', async ({ page, isMobile }) => {
    test.skip(isMobile, 'mouse gestures');
    await page.goto('/products/daisy-flower-earring');
    await page.getByRole('img', { name: 'Daisy Flower Earring - Image 1', exact: true }).click();
    await expect(viewer(page)).toBeVisible();
    const box = (await stage(page).boundingBox())!;
    await page.mouse.click(box.x + box.width / 2 + 60, box.y + box.height / 2);
    await expect.poll(() => scale(page)).toBeCloseTo(2.5, 1);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(() => scale(page)).toBe(1);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -400);
    await expect.poll(() => scale(page)).toBeGreaterThan(1.5);
    // Drag looks around the zoomed photo, never past its edge
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 5000, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(viewer(page)).toBeVisible();
    await page.getByRole('button', { name: 'Zoom out' }).click();
  });

  test('phone: tap opens it, double-tap zooms and back, swipe changes photo, pinch zooms', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'touch gestures');
    await page.goto('/products/daisy-flower-earring');
    const photo = page.getByRole('img', { name: 'Daisy Flower Earring - Image 1', exact: true });
    const at = (await photo.boundingBox())!;
    await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
    await expect(viewer(page)).toBeVisible();
    const box = (await stage(page).boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.touchscreen.tap(cx, cy);
    await page.touchscreen.tap(cx, cy);
    await expect.poll(() => scale(page)).toBeCloseTo(2.5, 1);
    await page.touchscreen.tap(cx, cy);
    await page.touchscreen.tap(cx, cy);
    await expect.poll(() => scale(page)).toBe(1);

    // Swipe left: the next photo
    await page.mouse.move(cx + 120, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 120, cy, { steps: 6 });
    await page.mouse.up();
    await expect(viewer(page)).toContainText('2 / 3');

    // Pinch: two fingers moving apart
    await stage(page).evaluate((el, [x, y]) => {
      const fire = (type: string, id: number, px: number) =>
        el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: px, clientY: y, bubbles: true, isPrimary: id === 1 }));
      fire('pointerdown', 1, x - 20);
      fire('pointerdown', 2, x + 20);
      for (let step = 1; step <= 5; step += 1) {
        fire('pointermove', 1, x - 20 - step * 20);
        fire('pointermove', 2, x + 20 + step * 20);
      }
      fire('pointerup', 1, x - 120);
      fire('pointerup', 2, x + 120);
    }, [cx, cy]);
    await expect.poll(() => scale(page)).toBeGreaterThan(2);
    await page.getByRole('button', { name: 'Close enlarged image' }).click();
    await expect(viewer(page)).toHaveCount(0);
  });

  test('the gallery itself swipes between photos', async ({ page }) => {
    await page.goto('/products/daisy-flower-earring');
    const track = page.getByTestId('gallery-track');
    await track.evaluate((el) => el.scrollTo({ left: el.clientWidth * 2 }));
    await expect(page.getByText('3 / 3')).toBeVisible();
  });
});

/** Stubs the shop's location API in the browser (the backend's own lookups are off in tests). */
async function stubLocation(context: BrowserContext | Page, pin?: { pin: string; status?: number; body?: object }, place?: { status?: number; body?: object }) {
  const asked: { url: string; method: string; body: string | null }[] = [];
  if (pin) {
    await context.route(`${API_URL()}/location/pincode/**`, async (route) => {
      asked.push({ url: route.request().url(), method: route.request().method(), body: route.request().postData() });
      await route.fulfill({ status: pin.status ?? 200, contentType: 'application/json', body: JSON.stringify(pin.body ?? {}) });
    });
  }
  if (place) {
    await context.route(`${API_URL()}/location/reverse**`, async (route) => {
      asked.push({ url: route.request().url(), method: route.request().method(), body: route.request().postData() });
      await route.fulfill({ status: place.status ?? 200, contentType: 'application/json', body: JSON.stringify(place.body ?? {}) });
    });
  }
  return asked;
}

const JAIPUR = { success: true, data: { pincode: '302001', city: 'Jaipur', district: 'Jaipur', state: 'Rajasthan', localities: ['Jaipur G.P.O.', 'Johari Bazar'] } };

test.describe('address forms', () => {
  test.beforeEach(async ({ context, api }) => {
    await signIn(context, await registerCustomer(api));
  });

  const openNewAddress = async (page: Page) => {
    await page.goto('/account/addresses');
    await page.getByRole('button', { name: /Add Your First Address|Add New Address/ }).first().click();
  };

  test('the phone field starts at India +91, checks as the shopper leaves it, and stores E.164', async ({ page, api }) => {
    await openNewAddress(page);
    await expect(page.getByRole('button', { name: 'Country code: IN +91, India' })).toBeVisible();
    const phone = page.getByLabel('Phone Number *');
    await expect(phone).toHaveAttribute('type', 'tel');
    await expect(phone).toHaveAttribute('autocomplete', 'tel');
    await phone.fill('12345');
    await page.getByLabel('Full Name').focus();
    await expect(page.getByText('Please enter a valid 10-digit mobile number')).toBeVisible();
    // The error goes as soon as the number is right
    await phone.fill('98765 01234');
    await expect(page.getByText('Please enter a valid 10-digit mobile number')).toHaveCount(0);
    await page.getByLabel('Full Name').fill('Meera Shopper');
    await page.getByLabel('Pincode').fill('302001');
    await page.getByLabel('Address Line 1').fill('14 Lotus Street');
    await page.getByLabel('City').fill('Jaipur');
    await page.getByLabel('State').fill('Rajasthan');
    await page.getByRole('button', { name: 'Add Address' }).click();
    await expect(page.getByText('Phone: +91 98765 01234')).toBeVisible();
  });

  test('an international number: the country is chosen from a searchable list', async ({ page, context }) => {
    await openNewAddress(page);
    await page.getByRole('button', { name: 'Country code: IN +91, India' }).click();
    const search = page.getByRole('combobox', { name: 'Search countries' });
    await expect(search).toBeFocused();
    await search.fill('united king');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Country code: GB +44, United Kingdom' })).toBeFocused();
    await page.getByLabel('Phone Number *').fill('07400 123456');
    await page.getByLabel('Full Name').fill('Ravi Abroad');
    await page.getByLabel('Pincode').fill('302001');
    await page.getByLabel('Address Line 1').fill('14 Lotus Street');
    await page.getByLabel('City').fill('Jaipur');
    await page.getByLabel('State').fill('Rajasthan');
    const saved = page.waitForResponse((r) => r.url().endsWith('/addresses') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Add Address' }).click();
    const response = await saved;
    expect(response.status()).toBe(201);
    expect(JSON.parse(response.request().postData()!).phone).toBe('+447400123456');
    await expect(page.getByText('Phone: +44 7400 123456')).toBeVisible();
    void context;
  });

  test('a pasted number with its own code moves the country, and Escape closes the list', async ({ page }) => {
    await openNewAddress(page);
    await page.getByLabel('Phone Number *').fill('+1 415 555 2671');
    await expect(page.getByRole('button', { name: /Country code: (US|CA) \+1, (United States|Canada)/ })).toBeVisible();
    await page.getByRole('button', { name: /Country code:/ }).click();
    await expect(page.getByRole('listbox', { name: 'Countries' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox', { name: 'Countries' })).toHaveCount(0);
  });

  test('six PIN digits fill the city and state and offer the areas; a typed city is kept', async ({ page }) => {
    const asked = await stubLocation(page, { pin: '302001', body: JAIPUR });
    await openNewAddress(page);
    await page.getByLabel('Pincode').fill('302001');
    await expect(page.getByTestId('pincode-status')).toContainText('Jaipur, Rajasthan');
    await expect(page.getByLabel('City')).toHaveValue('Jaipur');
    await expect(page.getByLabel('State')).toHaveValue('Rajasthan');
    await expect(page.getByLabel('Address Line 2')).toHaveAttribute('list', /.+/);
    expect(await page.locator('datalist option[value="Johari Bazar"]').count()).toBe(1);
    expect(asked).toHaveLength(1);
    expect(asked[0].url).toMatch(/\/location\/pincode\/302001$/);

    // A city the shopper typed is never replaced by a later lookup
    await page.getByLabel('City').fill('Amer');
    await page.getByLabel('Pincode').fill('30200');
    await page.getByLabel('Pincode').fill('302001');
    await expect(page.getByTestId('pincode-status')).toContainText('Jaipur, Rajasthan');
    await expect(page.getByLabel('City')).toHaveValue('Amer');
  });

  test('when the PIN lookup is down the form says so and is filled by hand', async ({ page }) => {
    // The e2e backend answers 503, as when India Post is down
    await openNewAddress(page);
    await page.getByLabel('Pincode').fill('302001');
    await expect(page.getByTestId('pincode-status')).toContainText(/not available|type your/i);
    await expect(page.getByLabel('City')).toHaveValue('');
    await page.getByLabel('Full Name').fill('Meera Shopper');
    await page.getByLabel('Phone Number *').fill('9876501234');
    await page.getByLabel('Address Line 1').fill('14 Lotus Street');
    await page.getByLabel('City').fill('Jaipur');
    await page.getByLabel('State').fill('Rajasthan');
    await page.getByRole('button', { name: 'Add Address' }).click();
    await expect(page.getByText('1 address saved')).toBeVisible();
  });

  test('"Use my current location" fills the address; the point goes in a POST body, never the URL', async ({ page, context }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 26.926037, longitude: 75.798123 });
    const asked = await stubLocation(page, { pin: '302016', body: { success: true, data: { pincode: '302016', city: 'Jaipur', district: 'Jaipur', state: 'Rajasthan', localities: ['Bani Park'] } } }, {
      body: { success: true, data: { addressLine1: '14 Lotus Street', addressLine2: 'Bani Park', city: 'Jaipur', state: 'Rajasthan', pincode: '302016', country: 'in', inIndia: true } },
    });
    await openNewAddress(page);
    await page.getByRole('button', { name: 'Use my current location' }).click();
    await expect(page.getByLabel('Address Line 1')).toHaveValue('14 Lotus Street');
    await expect(page.getByLabel('Address Line 2')).toHaveValue('Bani Park');
    await expect(page.getByLabel('City')).toHaveValue('Jaipur');
    await expect(page.getByLabel('State')).toHaveValue('Rajasthan');
    await expect(page.getByLabel('Pincode')).toHaveValue('302016');
    await expect(page.getByText(/add your house or flat number/i)).toBeVisible();
    const reverse = asked.find((a) => a.url.includes('/location/reverse'))!;
    expect(reverse.method).toBe('POST');
    expect(reverse.url).not.toMatch(/26\.9|75\.7/);
    expect(JSON.parse(reverse.body!)).toEqual({ lat: 26.926037, lon: 75.798123 });
  });

  test('a refused location permission is explained, and nothing else changes', async ({ page }) => {
    // No geolocation permission in this context: the browser refuses
    await openNewAddress(page);
    await page.getByLabel('City').fill('Jaipur');
    await page.getByRole('button', { name: 'Use my current location' }).click();
    await expect(page.getByText(/Location permission was not given/)).toBeVisible();
    await expect(page.getByLabel('City')).toHaveValue('Jaipur');
  });

  test('a location lookup that fails says so; a point outside India fills nothing', async ({ page, context }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 51.5237, longitude: -0.1585 });
    await stubLocation(page, undefined, { body: { success: true, data: { addressLine1: 'Baker Street', addressLine2: '', city: 'London', state: 'England', pincode: '', country: 'gb', inIndia: false } } });
    await openNewAddress(page);
    await page.getByRole('button', { name: 'Use my current location' }).click();
    await expect(page.getByText(/outside India/)).toBeVisible();
    await expect(page.getByLabel('City')).toHaveValue('');
    await page.unroute(`${API_URL()}/location/reverse**`);
    await stubLocation(page, undefined, { status: 503, body: { success: false, message: 'Address lookup is not available right now. Please type your address.' } });
    await page.getByRole('button', { name: 'Use my current location' }).click();
    await expect(page.getByText('Address lookup is not available right now. Please type your address.')).toBeVisible();
  });

  test('checkout: a new address is checked the same way and kept in the account', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'coral-beaded-bracelet', quantity: 1 }]);
    await stubLocation(page, { pin: '302001', body: JAIPUR });
    await page.goto('/checkout');
    await page.getByLabel('Full Name *').fill('Meera Shopper');
    await page.getByLabel('Phone Number *').fill('98765 01234');
    await page.getByLabel('Pincode *').fill('302001');
    await expect(page.getByLabel('City *')).toHaveValue('Jaipur');
    await page.getByLabel('Address Line 1 *').fill('14 Lotus Street');
    await expect(page.getByLabel('Save this address to my account')).toBeChecked();
    const saved = page.waitForResponse((r) => r.url().endsWith('/addresses') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Continue to Payment' }).click();
    expect((await saved).status()).toBe(201);
    await expect(page.getByRole('button', { name: 'Review Order' })).toBeVisible();
  });
});

test.describe('email checks match the server', () => {
  test('register: an address the server would refuse is caught under the field, a plus-address is fine', async ({ page }) => {
    let sent = false;
    page.on('request', (r) => {
      if (r.url().endsWith('/auth/register')) sent = true;
    });
    await page.goto('/register');
    const email = page.getByLabel('Email Address *');
    await email.fill('meera@example');
    await page.getByLabel('Full Name *').focus();
    await expect(page.getByText('Please enter a valid email address, like name@example.com')).toBeVisible();
    await email.fill('meera+gifts@example.store');
    await expect(page.getByText('Please enter a valid email address, like name@example.com')).toHaveCount(0);
    expect(sent).toBe(false);
  });

  test('contact form: email and optional phone are checked before sending', async ({ page }) => {
    await page.goto('/contact');
    await page.getByLabel('Full Name *').fill('Meera');
    await page.getByLabel('Email Address *').fill('meera@example');
    await page.getByLabel('Phone Number').fill('555');
    await page.getByLabel('Subject *').fill('Gift wrapping');
    await page.getByLabel('Message *').fill('Can the choker be gift wrapped?');
    await page.getByRole('button', { name: 'Send Message' }).click();
    await expect(page.getByText('Please enter a valid email address, like name@example.com')).toBeVisible();
    await expect(page.getByText('Please enter a valid 10-digit mobile number')).toBeVisible();
  });
});

test.describe('phones from 360 to 430 px', () => {
  test.beforeEach(({ isMobile }) => test.skip(!isMobile, 'phone widths'));

  for (const width of [360, 390, 412, 430]) {
    test(`${width} px: nothing is wider than the screen, with the new bars, panel and forms open`, async ({ page, context, api }) => {
      await page.setViewportSize({ width, height: 900 });
      const wide = () => page.evaluate((vw) => document.documentElement.scrollWidth > vw + 1, width);

      await page.goto('/products/daisy-flower-earring');
      await page.getByTestId('buy-bar').getByRole('button', { name: 'Add to bag', exact: true }).click();
      await expect(panel(page)).toBeVisible();
      expect(await wide()).toBe(false);

      await page.goto('/cart');
      await expect(page.getByTestId('checkout-bar')).toBeVisible();
      expect(await wide()).toBe(false);

      await page.goto('/shop');
      await expect(page.locator('article').first()).toBeVisible();
      expect(await wide()).toBe(false);

      await signIn(context, await registerCustomer(api));
      await page.goto('/account/addresses');
      await page.getByRole('button', { name: /Add Your First Address|Add New Address/ }).first().click();
      await page.getByRole('button', { name: /Country code:/ }).click();
      await expect(page.getByRole('listbox', { name: 'Countries' })).toBeVisible();
      expect(await wide()).toBe(false);
    });
  }
});
