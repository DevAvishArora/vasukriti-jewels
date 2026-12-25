import { test, expect, registerCustomer, signIn, newPassword, uniqueEmail, login, type Page, type Session } from '../fixtures';

let session: Session;

test.beforeEach(async ({ context, api }) => {
  session = await registerCustomer(api, { phone: '9876501234' });
  await signIn(context, session);
});

/** The newest toast with this text (earlier ones may still be on screen). */
const toast = (page: Page, text: string | RegExp) => page.locator('[data-sonner-toast]').filter({ hasText: text }).first();

test.describe('profile', () => {
  test('shows the account and saves a new name and phone', async ({ page, api }) => {
    await page.goto('/account/profile');
    await expect(page.getByRole('heading', { name: 'My Profile' })).toBeVisible();
    await expect(page.getByLabel('Member Since')).toHaveValue(new Date().toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric' }));
    await page.getByRole('button', { name: 'Edit Profile' }).click();
    await page.getByLabel(/full name/i).fill('Meera Iyer');
    await page.getByLabel(/phone/i).fill('9123456780');
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(toast(page, /updated/i)).toBeVisible();
    const me = await api.as(session.token).get('/auth/me');
    expect(me.body.data.user.fullName).toBe('Meera Iyer');
    // Stored as E.164 (the field shows India, +91, by default)
    expect(me.body.data.user.phone).toBe('+919123456780');
    await page.reload();
    await expect(page.getByLabel(/full name/i)).toHaveValue('Meera Iyer');
  });

  test('cancel throws the edits away', async ({ page }) => {
    await page.goto('/account/profile');
    await page.getByRole('button', { name: 'Edit Profile' }).click();
    await page.getByLabel(/full name/i).fill('Someone Else');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByLabel(/full name/i)).toHaveValue('Meera Shopper');
  });

  test('changing the email needs the current password', async ({ page, api }) => {
    const next = uniqueEmail('moved');
    await page.goto('/account/profile');
    await page.getByRole('button', { name: 'Edit Profile' }).click();
    await page.getByLabel(/email/i).fill(next);
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByText('Enter your current password to change your email')).toBeVisible();
    // A wrong password is refused by the server and the email stays
    await page.getByLabel(/current password/i).fill('Not-my-password-1');
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByText(/password is incorrect|incorrect password|current password/i).first()).toBeVisible();
    expect((await api.as(session.token).get('/auth/me')).body.data.user.email).toBe(session.email);
    // The right password changes it; the new address logs in
    await page.getByLabel(/current password/i).fill(session.password);
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(toast(page, /.+/).first()).toBeVisible();
    await expect.poll(async () => (await api.as(session.token).get('/auth/me')).body.data.user.email).toBe(next);
    await login(api, next, session.password);
  });
});

test.describe('password', () => {
  test('changes the password; the old one stops working', async ({ page, api }) => {
    const fresh = newPassword();
    await page.goto('/account/password');
    await page.getByLabel('Current Password', { exact: true }).fill(session.password);
    await page.getByLabel('New Password', { exact: true }).fill(fresh);
    await page.getByLabel('Confirm New Password', { exact: true }).fill(fresh);
    await page.getByRole('button', { name: 'Change Password' }).click();
    await expect(toast(page, 'Password changed successfully')).toBeVisible();
    expect((await api.post('/auth/login', { email: session.email, password: session.password })).status).toBe(401);
    await login(api, session.email, fresh);
  });

  test('a wrong current password is refused with the server reason', async ({ page }) => {
    await page.goto('/account/password');
    await page.getByLabel('Current Password', { exact: true }).fill('Wrong-current-1');
    await page.getByLabel('New Password', { exact: true }).fill('Another-pass-1');
    await page.getByLabel('Confirm New Password', { exact: true }).fill('Another-pass-1');
    await page.getByRole('button', { name: 'Change Password' }).click();
    await expect(toast(page, /incorrect/i)).toBeVisible();
  });

  test('a mismatch and a short password are caught on the page', async ({ page }) => {
    await page.goto('/account/password');
    await page.getByLabel('Current Password', { exact: true }).fill(session.password);
    await page.getByLabel('New Password', { exact: true }).fill('abc');
    await page.getByLabel('Confirm New Password', { exact: true }).fill('abd');
    await page.getByRole('button', { name: 'Change Password' }).click();
    await expect(page.getByText('Password must be at least 8 characters')).toBeVisible();
    await expect(page.getByText("Passwords don't match")).toBeVisible();
  });
});

async function addAddress(page: Page, { name = 'Meera Shopper', line1 = '14 Lotus Street', city = 'Jaipur', isDefault = false } = {}) {
  const addButton = page.getByRole('button', { name: /Add New Address|Add Your First Address/ });
  await addButton.first().click();
  await page.getByLabel('Full Name').fill(name);
  await page.getByLabel('Phone').fill('9876501234');
  await page.getByLabel('Address Line 1').fill(line1);
  await page.getByLabel('City').fill(city);
  await page.getByLabel('State').fill('Rajasthan');
  await page.getByLabel('Pincode').fill('302001');
  if (isDefault) await page.getByLabel('Set as default address').check();
  await page.getByRole('button', { name: 'Add Address' }).click();
  await expect(toast(page, 'Address added successfully')).toBeVisible();
}

test.describe('addresses', () => {
  test('the first address becomes the default', async ({ page }) => {
    await page.goto('/account/addresses');
    await expect(page.getByText('0 addresses saved')).toBeVisible();
    await addAddress(page);
    await expect(page.getByText('1 address saved')).toBeVisible();
    await expect(page.getByText('Default', { exact: true })).toBeVisible();
  });

  test('add, edit, set default and delete', async ({ page }) => {
    await page.goto('/account/addresses');
    await addAddress(page, { line1: '14 Lotus Street' });
    await addAddress(page, { line1: '9 Mango Lane', city: 'Udaipur' });
    await expect(page.getByText('2 addresses saved')).toBeVisible();

    const mango = page.locator('div.border').filter({ hasText: '9 Mango Lane' }).last();
    await mango.getByRole('button', { name: 'Set as Default' }).click();
    await expect(toast(page, 'Default address updated')).toBeVisible();
    await expect(mango.getByText('Default', { exact: true })).toBeVisible();
    await expect(page.getByText('Default', { exact: true })).toHaveCount(1);

    await mango.getByRole('button', { name: 'Edit address' }).click();
    await page.getByLabel('City').fill('Jodhpur');
    await page.getByRole('button', { name: 'Update Address' }).click();
    await expect(toast(page, 'Address updated successfully')).toBeVisible();
    await expect(page.getByText(/Jodhpur/)).toBeVisible();

    page.once('dialog', (d) => d.accept());
    await page.locator('div.border').filter({ hasText: '14 Lotus Street' }).last().getByRole('button', { name: 'Delete address' }).click();
    await expect(toast(page, 'Address deleted successfully')).toBeVisible();
    await expect(page.getByText('1 address saved')).toBeVisible();
  });

  test('declining the delete confirmation keeps the address', async ({ page }) => {
    await page.goto('/account/addresses');
    await addAddress(page);
    page.once('dialog', (d) => d.dismiss());
    await page.getByRole('button', { name: 'Delete address' }).click();
    await expect(page.getByText('1 address saved')).toBeVisible();
  });

  test('invalid phone and pincode are caught on the page', async ({ page }) => {
    await page.goto('/account/addresses');
    await page.getByRole('button', { name: /Add Your First Address|Add New Address/ }).first().click();
    await page.getByLabel('Full Name').fill('Meera');
    await page.getByLabel('Phone').fill('12345');
    await page.getByLabel('Address Line 1').fill('14 Lotus Street');
    await page.getByLabel('City').fill('Jaipur');
    await page.getByLabel('State').fill('Rajasthan');
    await page.getByLabel('Pincode').fill('0123');
    await page.getByRole('button', { name: 'Add Address' }).click();
    await expect(page.getByText('Please enter a valid 10-digit mobile number')).toBeVisible();
    await expect(page.getByText('Please provide a valid 6-digit pincode')).toBeVisible();
  });

  test('another customer cannot see or change these addresses', async ({ page, api }) => {
    await page.goto('/account/addresses');
    await addAddress(page);
    const mine = await api.as(session.token).get('/addresses');
    const id = (mine.body.data.addresses ?? mine.body.data)[0]._id;
    const other = await registerCustomer(api);
    const theirs = await api.as(other.token).get('/addresses');
    expect((theirs.body.data.addresses ?? theirs.body.data).length).toBe(0);
    const full = { label: 'home', fullName: 'Not Mine', phone: '9876501234', addressLine1: '1 Other Road', city: 'Elsewhere', state: 'Goa', pincode: '403001' };
    expect((await api.as(other.token).put(`/addresses/${id}`, full)).status).toBe(404);
    expect((await api.as(other.token).patch(`/addresses/${id}/set-default`)).status).toBe(404);
    expect((await api.as(other.token).delete(`/addresses/${id}`)).status).toBe(404);
    // Nothing changed for the owner
    const after = await api.as(session.token).get('/addresses');
    expect((after.body.data.addresses ?? after.body.data)[0].city).toBe('Jaipur');
  });
});

test.describe('account pages', () => {
  test('the account page links to every section', async ({ page }) => {
    await page.goto('/account');
    await expect(page).toHaveURL(/\/account\/profile$/);
    const nav = page.getByRole('navigation', { name: 'My account' });
    for (const name of [/orders/i, /addresses/i, /profile/i, /password/i, /wishlist/i]) {
      await expect(nav.getByRole('link', { name })).toBeVisible();
    }
  });

  test('on a phone the sections are a row of tabs under the title, nothing floats over the page', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone layout');
    await page.goto('/account/profile');
    const nav = page.getByRole('navigation', { name: 'My account' });
    await expect(nav.getByRole('link', { name: 'Profile' })).toHaveAttribute('aria-current', 'page');
    // In the page flow, under the title, above the content
    const title = await page.getByRole('heading', { level: 1, name: 'My Account' }).boundingBox();
    const tabs = await nav.boundingBox();
    expect(tabs!.y).toBeGreaterThan(title!.y);
    expect(await nav.evaluate((el) => getComputedStyle(el).position)).toBe('static');
    // Every tab is a full-size target
    for (const link of await nav.getByRole('link').all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await nav.getByRole('link', { name: 'Addresses' }).click();
    await expect(page).toHaveURL(/\/account\/addresses$/);
  });

  test('orders list is empty for a new customer, with a way to shop', async ({ page }) => {
    await page.goto('/account/orders');
    await expect(page.getByText(/no orders/i).first()).toBeVisible();
  });
});
