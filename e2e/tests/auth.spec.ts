import { test, expect, registerCustomer, signIn, linkInMail, newPassword, uniqueEmail, login, type Page } from '../fixtures';

async function fillRegister(page: Page, { name = 'Meera Shopper', email = uniqueEmail(), phone = '', password = newPassword(), confirm = password } = {}) {
  await page.getByLabel('Full Name *').fill(name);
  await page.getByLabel('Email Address *').fill(email);
  if (phone) await page.getByLabel('Phone Number').fill(phone);
  await page.getByLabel('Password *', { exact: true }).fill(password);
  await page.getByLabel('Confirm Password *').fill(confirm);
  await page.getByRole('button', { name: 'Create Account' }).click();
  return { email, password };
}

async function fillLogin(page: Page, email: string, password: string) {
  await page.getByLabel('Email Address').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign In' }).click();
}

const isSignedIn = (page: Page) => page.evaluate(() => !!localStorage.getItem('token'));

test.describe('register', () => {
  test('a new shopper registers and is signed in', async ({ page }) => {
    await page.goto('/register');
    await fillRegister(page, { phone: '9876543210' });
    await expect(page).not.toHaveURL(/\/register/);
    expect(await isSignedIn(page)).toBe(true);
  });

  test('a plus-address and a long top-level domain are accepted', async ({ page, api }) => {
    const email = `meera+gifts.${Date.now()}@example.store`;
    await page.goto('/register');
    const { password } = await fillRegister(page, { email });
    await expect(page).not.toHaveURL(/\/register/);
    expect(await isSignedIn(page)).toBe(true);
    // The address is stored as typed and works for login
    const session = await login(api, email, password);
    expect(session.user.email).toBe(email);
  });

  for (const [why, input, message] of [
    ['passwords that differ', { confirm: 'Different1!' }, 'Passwords do not match'],
    ['a short password', { password: 'Ab1!', confirm: 'Ab1!' }, 'Password must be at least 8 characters long'],
    ['markup in the name', { name: '<b>Meera</b>' }, 'Please use letters only in your name'],
    ['a phone that is not an Indian mobile', { phone: '12345' }, 'Please enter a valid 10-digit Indian mobile number'],
  ] as const) {
    test(`refuses ${why} before sending`, async ({ page }) => {
      let sent = false;
      page.on('request', (r) => {
        if (r.url().endsWith('/auth/register')) sent = true;
      });
      await page.goto('/register');
      await fillRegister(page, input as any);
      await expect(page.getByText(message)).toBeVisible();
      expect(sent).toBe(false);
    });
  }

  test('an invalid email is stopped by the field before sending', async ({ page }) => {
    let sent = false;
    page.on('request', (r) => {
      if (r.url().endsWith('/auth/register')) sent = true;
    });
    await page.goto('/register');
    await fillRegister(page, { email: 'meera@' });
    expect(await page.getByLabel('Email Address *').evaluate((el: HTMLInputElement) => el.validity.valid)).toBe(false);
    await expect(page).toHaveURL(/\/register/);
    expect(sent).toBe(false);
  });

  test('an email already registered gets the server message', async ({ page, api }) => {
    const existing = await registerCustomer(api);
    await page.goto('/register');
    await fillRegister(page, { email: existing.email });
    await expect(page.getByText(/This email cannot be used to create an account/)).toBeVisible();
  });

  test('register from login?redirect returns to the page asked for', async ({ page }) => {
    await page.goto('/login?redirect=%2Fcart');
    await page.getByRole('link', { name: 'Create one now' }).click();
    await expect(page).toHaveURL(/\/register\?redirect=/);
    await fillRegister(page);
    await expect(page).toHaveURL(/\/cart$/);
  });
});

test.describe('login and logout', () => {
  test('logs in and goes home', async ({ page, api }) => {
    const user = await registerCustomer(api);
    await page.goto('/login');
    await fillLogin(page, user.email, user.password);
    await expect(page).toHaveURL(/\/$/);
    expect(await isSignedIn(page)).toBe(true);
  });

  test('a wrong password is refused with a message that does not reveal the account', async ({ page, api }) => {
    const user = await registerCustomer(api);
    await page.goto('/login');
    await fillLogin(page, user.email, 'Wrong-password-1');
    await expect(page.getByText('Invalid email or password')).toBeVisible();
    await fillLogin(page, uniqueEmail('nobody'), 'Wrong-password-1');
    await expect(page.getByText('Invalid email or password')).toBeVisible();
    expect(await isSignedIn(page)).toBe(false);
  });

  test('empty fields and a bad email are caught before sending', async ({ page }) => {
    let sent = false;
    page.on('request', (r) => {
      if (r.url().endsWith('/auth/login')) sent = true;
    });
    await page.goto('/login');
    await page.getByRole('button', { name: 'Sign In' }).click();
    expect(await page.getByLabel('Email Address').evaluate((el: HTMLInputElement) => el.validity.valueMissing)).toBe(true);
    await page.getByLabel('Email Address').fill('not-an-email');
    await page.getByLabel('Password').fill('x');
    await page.getByRole('button', { name: 'Sign In' }).click();
    expect(await page.getByLabel('Email Address').evaluate((el: HTMLInputElement) => el.validity.valid)).toBe(false);
    expect(sent).toBe(false);
  });

  test('a protected page sends a guest to login and back afterwards', async ({ page, api }) => {
    const user = await registerCustomer(api);
    await page.goto('/account/addresses');
    await expect(page).toHaveURL(/\/login\?redirect=%2Faccount%2Faddresses/);
    await fillLogin(page, user.email, user.password);
    await expect(page).toHaveURL(/\/account\/addresses$/);
  });

  test('a redirect to another site is ignored', async ({ page, api }) => {
    const user = await registerCustomer(api);
    for (const target of ['https://evil.example', '//evil.example', '/%09/evil.example', 'javascript:alert(1)']) {
      await page.goto(`/login?redirect=${encodeURIComponent(target)}`);
      await fillLogin(page, user.email, user.password);
      await expect(page).toHaveURL((url) => url.host === new URL(page.url()).host && !url.pathname.startsWith('/login'));
      expect(new URL(page.url()).origin).toBe(new URL(process.env.E2E_BASE_URL as string).origin);
      await page.evaluate(() => localStorage.clear());
    }
  });

  test('logout ends the session and keeps the cart', async ({ page, context, api, isMobile }) => {
    await signIn(context, await registerCustomer(api));
    await page.goto('/products/coral-beaded-bracelet');
    await page.getByRole('button', { name: 'Add to bag', exact: true }).click();
    if (isMobile) {
      await page.getByRole('button', { name: 'Open menu' }).click();
      await page.getByRole('button', { name: 'Logout' }).click();
    } else {
      await page.getByRole('button', { name: /profile menu/ }).click();
      await page.getByRole('button', { name: 'Logout' }).click();
    }
    await expect.poll(() => isSignedIn(page)).toBe(false);
    await page.goto('/account');
    await expect(page).toHaveURL(/\/login/);
    const cart = await page.evaluate(() => JSON.parse(localStorage.getItem('cart-storage') || '{}').state.items.length);
    expect(cart).toBe(1);
  });

  test('an expired access token is refreshed without logging out', async ({ page, context, api }) => {
    const user = await registerCustomer(api);
    await signIn(context, { ...user, token: 'expired.or.invalid.token' });
    await page.goto('/account/orders');
    await expect(page).toHaveURL(/\/account\/orders$/);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('token'))).not.toBe('expired.or.invalid.token');
    expect(await isSignedIn(page)).toBe(true);
  });

  test('a session whose refresh token is invalid ends, and the shopper is asked to log in', async ({ page, context, api }) => {
    const user = await registerCustomer(api);
    await signIn(context, { ...user, token: 'bad.access.token', refreshToken: 'bad.refresh.token' });
    await page.goto('/account/orders');
    await expect(page).toHaveURL(/\/login/);
    expect(await isSignedIn(page)).toBe(false);
  });

  for (const [why, answer] of [
    ['the server fails (503)', { status: 503, body: { success: false, message: 'Service unavailable' } }],
    ['the shop is rate limiting (429)', { status: 429, body: { success: false, message: 'Too many requests' } }],
    ['the network is down', null],
  ] as const) {
    test(`an expired token is not a logout when the refresh fails because ${why}`, async ({ page, context, api }) => {
      const user = await registerCustomer(api);
      await signIn(context, { ...user, token: 'expired.or.invalid.token' });
      let refreshes = 0;
      await context.route('**/api/auth/refresh-token', (route) => {
        refreshes += 1;
        return answer ? route.fulfill({ status: answer.status, json: answer.body }) : route.abort('internetdisconnected');
      });
      await page.goto('/account/orders');
      await expect.poll(() => refreshes).toBeGreaterThan(0);
      // Still signed in, on the page asked for, with both tokens kept for the next try
      await expect(page).toHaveURL(/\/account\/orders$/);
      expect(await page.evaluate(() => localStorage.getItem('refreshToken'))).toBe(user.refreshToken);
      expect(await isSignedIn(page)).toBe(true);
      // Once the shop answers again, the session carries on
      await context.unroute('**/api/auth/refresh-token');
      await page.reload();
      await expect.poll(() => page.evaluate(() => localStorage.getItem('token'))).not.toBe('expired.or.invalid.token');
      await expect(page.getByRole('heading', { name: /My Orders|Orders/ }).first()).toBeVisible();
    });
  }

  test('a server fault on an ordinary request never logs the shopper out', async ({ page, context, api }) => {
    await signIn(context, await registerCustomer(api));
    await context.route('**/api/auth/me', (route) => route.fulfill({ status: 500, json: { success: false, message: 'boom' } }));
    await context.route('**/api/orders/my-orders**', (route) => route.abort('internetdisconnected'));
    await page.goto('/account/orders');
    await expect(page).toHaveURL(/\/account\/orders$/);
    await page.waitForLoadState('networkidle');
    expect(await isSignedIn(page)).toBe(true);
  });

  test('a bag filled as a guest is still there after signing in through the login form', async ({ page, api }) => {
    const user = await registerCustomer(api);
    await page.goto('/products/coral-beaded-bracelet');
    await page.getByRole('button', { name: 'Add to bag', exact: true }).click();
    await page.goto('/login?redirect=%2Fcart');
    await fillLogin(page, user.email, user.password);
    await expect(page).toHaveURL(/\/cart$/);
    await expect(page.getByText('Coral Beaded Bracelet').first()).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cart-storage') || '{}').state.items.length)).toBe(1);
  });

  test('too many wrong passwords show the rate-limit message', async ({ page, api }) => {
    const user = await registerCustomer(api);
    for (let i = 0; i < 10; i += 1) await api.post('/auth/login', { email: user.email, password: `Wrong-${i}-x` });
    await page.goto('/login');
    await fillLogin(page, user.email, user.password);
    await expect(page.getByText('Too many login attempts for this account, please try again in 15 minutes.')).toBeVisible();
    expect(await isSignedIn(page)).toBe(false);
  });
});

test.describe('forgot and reset password', () => {
  test('the full reset: request, email link, new password, sign in with it', async ({ page, api }) => {
    const user = await registerCustomer(api);
    await page.goto('/login');
    await page.getByRole('link', { name: 'Forgot?' }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
    await page.getByLabel(/email/i).fill(user.email);
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByText('Check your email')).toBeVisible();

    const link = await linkInMail(user.email, '/reset-password');
    await page.goto(`${link.pathname}${link.search}`);
    const fresh = newPassword();
    await page.getByLabel(/^new password|^password/i).first().fill(fresh);
    await page.getByLabel(/confirm/i).fill(fresh);
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page).toHaveURL(/\/login/);
    expect((await api.post('/auth/login', { email: user.email, password: user.password })).status).toBe(401);
    await fillLogin(page, user.email, fresh);
    await expect(page).toHaveURL(/\/$/);
  });

  test('an unknown email gets the same answer as a real one', async ({ page }) => {
    await page.goto('/forgot-password');
    await page.getByLabel(/email/i).fill(uniqueEmail('nobody'));
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByText('Check your email')).toBeVisible();
  });

  test('the reset page without a token explains the link is missing', async ({ page }) => {
    await page.goto('/reset-password');
    await expect(page.getByText('Reset link missing')).toBeVisible();
  });

  test('a used or forged token is refused', async ({ page }) => {
    await page.goto('/reset-password?token=0123456789abcdef0123456789abcdef');
    const pw = newPassword();
    await page.getByLabel(/^new password|^password/i).first().fill(pw);
    await page.getByLabel(/confirm/i).fill(pw);
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByText('Invalid or expired reset token')).toBeVisible();
  });

  test('mismatched new passwords are caught on the page', async ({ page }) => {
    await page.goto('/reset-password?token=abc');
    await page.getByLabel(/^new password|^password/i).first().fill('Abcdef1!');
    await page.getByLabel(/confirm/i).fill('Abcdef2!');
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByText('Passwords do not match')).toBeVisible();
  });
});


test.describe('verify email', () => {
  test('a link with a good token confirms the email', async ({ page }) => {
    // The suite's accounts are verified at registration (AUTO_VERIFY_EMAIL); the token check
    // itself is covered by the backend tests (routes-auth.test.js)
    await page.route('**/api/auth/verify-email/good-token', (route) =>
      route.fulfill({ json: { success: true, message: 'Email verified successfully' } })
    );
    await page.goto('/verify-email?token=good-token');
    await expect(page.getByText('Email verified successfully')).toBeVisible();
  });

  test('a used, forged or expired token is refused with the reason', async ({ page }) => {
    await page.goto('/verify-email?token=not-a-real-token');
    await expect(page.getByText(/invalid or (has )?expired/i).first()).toBeVisible();
  });

  test('a link without a token says the link is incomplete', async ({ page }) => {
    await page.goto('/verify-email');
    await expect(page.getByText('Invalid verification link. No token provided.')).toBeVisible();
  });
});
