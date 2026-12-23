import { test, expect, API_URL, SETTINGS, adminLogin } from '../fixtures';

const RETURNS_PROMISES = [/easy returns/i, /\d+[- ]day returns?/i, /free returns/i, /return within/i, /money[- ]back/i, /exchange within/i];
const main = (page) => page.getByRole('main');

test.describe('contact page', () => {
  test('shows phone, email and address from Settings, with working links', async ({ page }) => {
    await page.goto('/contact');
    await expect(main(page).getByRole('link', { name: SETTINGS.phone }).first()).toHaveAttribute('href', 'tel:+919876543210');
    await expect(main(page).getByRole('link', { name: SETTINGS.email })).toHaveAttribute('href', `mailto:${SETTINGS.email}`);
    for (const part of ['12 Artisan Lane', 'Jaipur, Rajasthan 302001', 'India']) await expect(main(page)).toContainText(part);
  });

  test('hides every contact field Settings leaves empty', async ({ page }) => {
    const empty = { siteName: 'Vasukriti Jewels', contactEmail: '', contactPhone: '', address: {}, socialMedia: {} };
    await page.route(`${API_URL()}/settings/public`, (r) =>
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: empty }) })
    );
    await page.goto('/contact');
    await expect(page.getByRole('heading', { name: 'Get In Touch' })).toBeVisible();
    await expect(main(page).getByRole('heading', { name: 'Phone', exact: true })).toHaveCount(0);
    await expect(main(page).getByRole('heading', { name: 'Email', exact: true })).toHaveCount(0);
    await expect(main(page).getByRole('heading', { name: 'Address', exact: true })).toHaveCount(0);
    await expect(page.locator('a[href^="tel:"], a[href^="mailto:"]')).toHaveCount(0);
    // No placeholder number or address is invented
    await expect(page.locator('body')).not.toContainText(/\+91 ?\d{5} ?\d{5}|1234567890|example\.com/);
  });

  test.fixme('business hours come from Settings, not a fixed text', async ({ page }) => {
    // Owner decision needed: the contact page states "Monday - Saturday: 10 AM - 8 PM, Sunday:
    // 11 AM - 6 PM" in code. Settings has no hours field; add one, or remove the hours.
    await page.goto('/contact');
    await expect(main(page)).not.toContainText('Monday - Saturday: 10 AM - 8 PM');
  });

  test('the message form sends and confirms', async ({ page, api }) => {
    await page.goto('/contact');
    await page.getByLabel('Full Name *').fill('Meera Shopper');
    await page.getByLabel('Email Address *').fill('meera@shop.e2e.test');
    await page.getByLabel('Subject *').fill('Gift wrapping');
    await page.getByLabel('Message *').fill('Can the Kundan choker be gift wrapped, please?');
    await page.getByRole('button', { name: 'Send Message' }).click();
    await expect(page.getByText("Message sent successfully! We'll get back to you soon.")).toBeVisible();
    const admin = api.as((await adminLogin(api)).token);
    const inbox = await admin.get('/contact?limit=100');
    const messages = inbox.body.data.contacts ?? inbox.body.data.messages ?? inbox.body.data;
    expect(messages.some((m) => m.subject === 'Gift wrapping')).toBe(true);
  });

  test('the message form needs the required fields', async ({ page }) => {
    let sent = false;
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/contact')) sent = true;
    });
    await page.goto('/contact');
    await page.getByRole('button', { name: 'Send Message' }).click();
    expect(sent).toBe(false);
  });
});

test.describe('policies', () => {
  for (const type of ['shipping', 'returns', 'privacy', 'terms']) {
    test(`/policies/${type} opens with its heading and the contact details from Settings`, async ({ page }) => {
      const res = await page.goto(`/policies/${type}`);
      expect(res?.status()).toBe(200);
      await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible();
      await expect(main(page).getByRole('link', { name: SETTINGS.email })).toBeVisible();
      const text = await main(page).innerText();
      for (const promise of RETURNS_PROMISES) expect(text).not.toMatch(promise);
    });
  }

  test('the returns policy says plainly that returns are not offered', async ({ page }) => {
    await page.goto('/policies/returns');
    await expect(main(page).getByRole('heading', { level: 1, name: 'Returns Policy' })).toBeVisible();
    await expect(main(page).getByText('We do not offer returns or exchanges.')).toBeVisible();
  });

  test('the shipping policy quotes the shipping rule from Settings', async ({ page }) => {
    await page.goto('/policies/shipping');
    await expect(main(page)).toContainText(`₹${SETTINGS.freeShippingThreshold.toLocaleString('en-IN')}`);
    await expect(main(page)).toContainText(`₹${SETTINGS.shippingCharge}`);
  });

  test('an unknown policy is a 404', async ({ page }) => {
    const res = await page.goto('/policies/refunds-galore');
    expect(res?.status()).toBe(404);
  });

  for (const [old, current] of [
    ['/terms', '/policies/terms'],
    ['/privacy', '/policies/privacy'],
    ['/shipping', '/policies/shipping'],
  ]) {
    test(`the old ${old} page leads to the one published policy`, async ({ page }) => {
      await page.goto(old);
      await expect(page).toHaveURL(new RegExp(`${current}$`));
      await expect(main(page)).not.toContainText(/gold rate|daily gold/i);
    });
  }
});

test.describe('FAQ and about', () => {
  test('the FAQ lists the published questions, not drafts, and answers open', async ({ page }) => {
    await page.goto('/faq');
    await expect(page.getByRole('button', { name: 'How long does delivery take?' })).toBeVisible();
    await expect(page.getByText('A draft question')).toHaveCount(0);
    await page.getByRole('button', { name: 'Do you offer cash on delivery?' }).click();
    await expect(page.getByText('Yes, cash on delivery is available.')).toBeVisible();
  });

  test('the FAQ search filters the questions', async ({ page }) => {
    await page.goto('/faq');
    await page.getByPlaceholder('Search for answers...').fill('cash');
    await expect(page.getByRole('button', { name: 'Do you offer cash on delivery?' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'How long does delivery take?' })).toHaveCount(0);
  });

  test('the about page shows the CMS content', async ({ page }) => {
    await page.goto('/about');
    await expect(page.getByRole('heading', { level: 1, name: 'About Vasukriti' })).toBeVisible();
    await expect(page.getByText('We work with artisans to make jewellery for every day.')).toBeVisible();
  });
});

test.describe('not found', () => {
  test('an unknown address is a 404 with the shop around it and a way back', async ({ page }) => {
    const res = await page.goto('/this-page-does-not-exist');
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    await expect(page.getByRole('banner')).toBeVisible();
    await page.getByRole('link', { name: 'Browse the shop' }).click();
    await expect(page).toHaveURL(/\/shop$/);
  });
});
