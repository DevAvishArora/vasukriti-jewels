import { test, expect, fillCart, registerCustomer, signIn, adminLogin, rupees, type Page } from '../fixtures';
import crypto from 'node:crypto';

const applyCoupon = async (page: Page, code: string) => {
  await page.getByLabel('Coupon code').fill(code);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
};
const discountRow = (page: Page) => page.locator('div.flex.justify-between').filter({ has: page.getByText('Discount', { exact: true }) });
/** The message under the coupon field (Next.js also has a role=alert route announcer). */
const couponMessage = (page: Page) => page.locator('p[role="alert"]');
const totalRow = (page: Page) => page.locator('div.flex.justify-between').filter({ has: page.getByText('Total', { exact: true }) }).last();

test.describe('coupons in the cart', () => {
  test('a guest can use a coupon too (its once-per-customer limit is checked at checkout)', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'charm-link-bracelet', quantity: 1 }]); // 750
    await page.goto('/cart');
    await applyCoupon(page, 'WELCOME10');
    await expect(discountRow(page)).toContainText('-₹75');
    await expect(totalRow(page)).toContainText('₹754');
  });

  test('a guest is told why a coupon cannot be used', async ({ page, context, api }) => {
    await fillCart(context, api, [{ slug: 'charm-link-bracelet', quantity: 1 }]);
    await page.goto('/cart');
    await applyCoupon(page, 'NOSUCHCODE');
    await expect(couponMessage(page)).toContainText('Invalid coupon code');
  });

  test.describe('logged in', () => {
    test.beforeEach(async ({ context, api }) => {
      await signIn(context, await registerCustomer(api));
    });

    test('a valid percentage coupon takes 10% off the total, whatever case it is typed in', async ({ page, context, api }) => {
      await fillCart(context, api, [{ slug: 'charm-link-bracelet', quantity: 1 }]); // 750
      await page.goto('/cart');
      await applyCoupon(page, 'welcome10');
      await expect(discountRow(page)).toContainText('-₹75');
      await expect(totalRow(page)).toContainText('₹754'); // 750 - 75 + 79 shipping
      await expect(page.getByText('WELCOME10')).toBeVisible();
    });

    test('the discount follows the cart when the quantity changes', async ({ page, context, api }) => {
      await fillCart(context, api, [{ slug: 'charm-link-bracelet', quantity: 1 }]);
      await page.goto('/cart');
      await applyCoupon(page, 'WELCOME10');
      await expect(discountRow(page)).toContainText('-₹75');
      await page.getByRole('button', { name: 'Increase quantity' }).first().click();
      await expect(discountRow(page)).toContainText('-₹150');
    });

    test('removing the coupon removes the discount', async ({ page, context, api }) => {
      await fillCart(context, api, [{ slug: 'charm-link-bracelet', quantity: 1 }]);
      await page.goto('/cart');
      await applyCoupon(page, 'WELCOME10');
      await expect(discountRow(page)).toBeVisible();
      await page.getByRole('button', { name: 'Remove', exact: true }).click();
      await expect(discountRow(page)).toHaveCount(0);
      expect(rupees(await totalRow(page).innerText())).toBe(750 + 79);
    });

    for (const [name, code, message] of [
      ['an unknown code', 'NOSUCHCODE', 'Invalid coupon code'],
      ['an expired coupon', 'EXPIRED20', 'This coupon has expired'],
      ['a coupon whose uses ran out', 'USEDUP50', 'This coupon has reached its usage limit'],
      ['a coupon below its minimum order', 'BIG300', 'Minimum order amount of ₹3000 required'],
    ] as const) {
      test(`${name} is refused with the reason`, async ({ page, context, api }) => {
        await fillCart(context, api, [{ slug: 'charm-link-bracelet', quantity: 1 }]);
        await page.goto('/cart');
        await applyCoupon(page, code);
        await expect(couponMessage(page)).toContainText(message);
        await expect(discountRow(page)).toHaveCount(0);
      });
    }

    test('an empty code asks for one', async ({ page, context, api }) => {
      await fillCart(context, api, [{ slug: 'charm-link-bracelet', quantity: 1 }]);
      await page.goto('/cart');
      await page.getByRole('button', { name: 'Apply', exact: true }).click();
      await expect(couponMessage(page)).toContainText('Please enter a coupon code');
    });

    test('a fixed coupon applies once the minimum order is met', async ({ page, context, api }) => {
      await fillCart(context, api, [{ slug: 'kundan-choker-necklace', quantity: 2 }]); // 3000
      await page.goto('/cart');
      await applyCoupon(page, 'BIG300');
      await expect(discountRow(page)).toContainText('-₹300');
      await expect(totalRow(page)).toContainText('₹2,700'); // free shipping above ₹2,500
    });

    test('a coupon the admin turns off stops applying', async ({ page, context, api }) => {
      const admin = api.as((await adminLogin(api)).token);
      const code = `FLASH${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const created = await admin.post('/coupons', {
        code,
        description: 'Flash sale',
        discountType: 'fixed',
        discountValue: 100,
        validUntil: new Date(Date.now() + 86400000).toISOString(),
        isActive: true,
      });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const id = created.body.data.coupon?._id ?? created.body.data._id;
      await fillCart(context, api, [{ slug: 'charm-link-bracelet', quantity: 1 }]);
      await page.goto('/cart');
      await applyCoupon(page, code);
      await expect(discountRow(page)).toContainText('-₹100');
      expect((await admin.patch(`/coupons/${id}/toggle`)).status).toBe(200);
      await page.reload();
      await expect(page.getByText('(not applied)')).toBeVisible();
      await expect(discountRow(page)).toHaveCount(0);
    });
  });
});
