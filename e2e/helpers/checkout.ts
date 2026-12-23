import { type Page } from '../fixtures';

/** Fills the checkout's new-address form and moves to the payment step. */
export async function fillShipping(page: Page) {
  await page.getByLabel('Full Name *').fill('Meera Shopper');
  await page.getByLabel('Phone Number *').fill('9876501234');
  await page.getByLabel('Address Line 1 *').fill('14 Lotus Street');
  await page.getByLabel('City *').fill('Jaipur');
  await page.getByLabel('State *').fill('Rajasthan');
  await page.getByLabel('Pincode *').fill('302001');
  await page.getByRole('button', { name: 'Continue to Payment' }).click();
}

/** Picks the payment method and opens the review step. */
export async function chooseAndReview(page: Page, method: 'cod' | 'razorpay') {
  await page.locator(`label[for="${method}"]`).click();
  await page.getByRole('button', { name: 'Review Order' }).click();
}
