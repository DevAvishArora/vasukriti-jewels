import { test, expect, registerCustomer, signIn, adminLogin, createProduct, type Page } from '../fixtures';

const openReviews = async (page: Page, slug: string) => {
  await page.goto(`/products/${slug}`);
  await page.getByRole('button', { name: 'REVIEWS' }).click();
};

const writeReview = async (page: Page, title: string, comment: string) => {
  await page.getByRole('button', { name: 'Write a Review' }).first().click();
  await page.getByRole('button', { name: '4 stars' }).click();
  await page.getByLabel('Review Title (Optional)').fill(title);
  await page.getByLabel('Your Review *').fill(comment);
  await page.getByRole('button', { name: /submit/i }).click();
};

test.describe('reviews', () => {
  test('a guest is asked to log in and comes back to the product', async ({ page }) => {
    await openReviews(page, 'daisy-flower-earring');
    const link = page.getByRole('main').getByRole('link', { name: 'Sign in to write a review' });
    await expect(link).toHaveAttribute('href', '/login?redirect=%2Fproducts%2Fdaisy-flower-earring');
  });

  test('a posted review stays hidden until an admin approves it', async ({ page, context, api }) => {
    const admin = api.as((await adminLogin(api)).token);
    const product = await createProduct(admin, { stock: 5 });
    await signIn(context, await registerCustomer(api));
    await openReviews(page, product.slug);
    await writeReview(page, 'Bright and light', 'The colours are lovely and it is easy to wear all day.');
    await expect(page.getByText('Your review will be visible after approval.')).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'REVIEWS' }).click();
    await expect(page.getByText('Bright and light')).toHaveCount(0);

    const pending = await admin.get('/reviews?status=pending&limit=100');
    const review = (pending.body.data.reviews ?? pending.body.data).find((r) => r.title === 'Bright and light');
    expect(review, 'the review is in the moderation queue').toBeTruthy();
    expect((await admin.patch(`/reviews/${review._id}/status`, { status: 'approved' })).status).toBe(200);

    await page.reload();
    await page.getByRole('button', { name: 'REVIEWS' }).click();
    await expect(page.getByText('Bright and light')).toBeVisible();
  });

  test('a second review of the same product is refused', async ({ page, context, api }) => {
    const admin = api.as((await adminLogin(api)).token);
    const product = await createProduct(admin, { stock: 5 });
    const shopper = await registerCustomer(api);
    const first = await api.as(shopper.token).post('/reviews', { product: product._id, rating: 5, comment: 'First review of this piece, very pretty.' });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    await signIn(context, shopper);
    await openReviews(page, product.slug);
    await writeReview(page, 'Again', 'Trying to review the same piece a second time.');
    await expect(page.getByText('You have already reviewed this product')).toBeVisible();
  });

  test('a review needs a rating and a comment', async ({ page, context, api }) => {
    await signIn(context, await registerCustomer(api));
    await openReviews(page, 'cluster-disc-stud-earring');
    await page.getByRole('button', { name: 'Write a Review' }).first().click();
    await page.getByRole('button', { name: /submit/i }).click();
    await expect(page.getByText(/rating/i).filter({ hasText: /select|required|choose/i }).first()).toBeVisible();
  });

  test('helpful: a signed-in shopper can mark an approved review, a guest is asked to log in', async ({ page, context, api }) => {
    const admin = api.as((await adminLogin(api)).token);
    const product = await createProduct(admin, { stock: 5 });
    const author = await registerCustomer(api);
    const posted = await api.as(author.token).post('/reviews', { product: product._id, rating: 5, comment: 'A review for the helpful button test.' });
    expect((await admin.patch(`/reviews/${posted.body.data.review?._id ?? posted.body.data._id}/status`, { status: 'approved' })).status).toBe(200);

    await openReviews(page, product.slug);
    await page.getByRole('button', { name: /Helpful/ }).first().click();
    await expect(page.getByText('Please login to mark as helpful')).toBeVisible();

    await signIn(context, await registerCustomer(api));
    await openReviews(page, product.slug);
    const helpful = page.getByRole('button', { name: /Helpful/ }).first();
    await expect(helpful).toHaveText(/^Helpful\s*$/);
    await helpful.click();
    await expect(page.getByText('Marked as helpful')).toBeVisible();
    await expect(helpful).toHaveText(/Helpful \(1\)/);
  });
});
