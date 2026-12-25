# End-to-end tests

Playwright tests that run the real shop: the Express backend on an in-memory MongoDB and the
production build of the Next.js frontend. Every spec runs twice, as a phone (Pixel 7, 390x844)
and as a desktop (1440x900). The backend API's own tests live in `backend/test`; its route
coverage table is in [backend/test/README.md](../backend/test/README.md).

## Run

```bash
npm ci --prefix backend && npm ci --prefix frontend && npm ci --prefix e2e
cd e2e
npx playwright install chromium   # once
npx playwright test               # both projects; or: npm run test:phone / npm run test:desktop
npx playwright show-report        # after a run
```

`global-setup.ts` starts everything and the returned teardown stops it:

1. `stack/backend.js` starts MongoDB in memory, seeds it through the backend's own models
   (`stack/seed.js`) and starts the API on a free port (5055 if free) with `NODE_ENV=development`,
   `AUTO_VERIFY_EMAIL=true` and dummy JWT, Razorpay and Cloudinary secrets. No `.env` file is read.
2. A second backend (`stack/backend.js` with `E2E_SHIPROCKET_MODE=1`, on 5056 if free): the same
   app on the same database, with Shiprocket set up against the backend tests' fake Shiprocket
   (`backend/test/helpers/fakeShiprocket.js`). Only `shiprocket.spec.ts` uses it; every other spec
   runs against the first backend, where Shiprocket is not set up.
3. `next build` runs with `NEXT_PUBLIC_API_URL` pointing at the first API, then `next start`
   (3055 if free). It builds every time: the storefront pages are rendered on the server with the
   seeded data, and each run seeds new ids, so an earlier build (or Next's data cache, which the
   stack clears) would show records that no longer exist.

Logs go to `test-results/stack-logs/`. A full run takes about 6 minutes on a laptop.

### Faster loop while writing tests

```bash
export E2E_ADMIN_PASSWORD=... E2E_STAFF_PASSWORD=... E2E_CUSTOMER_PASSWORD=...   # any strong values
node stack/stack.js                       # keeps the stack up; Ctrl-C stops it
E2E_REUSE_STACK=1 npx playwright test tests/cart.spec.ts
```

## What is fake, and what is never reached

- **Passwords** for the seeded admin, staff and customer are generated per run and reach the
  tests through `process.env` only. They are never written to disk or printed.
- **Mail** never leaves the process: the transport keeps each message, and the tests read them
  from a mailbox on a separate local port (`mailTo`, `linkInMail` in `fixtures.ts`), for example
  to follow a password-reset link.
- **Cloudinary**: uploads are accepted and answered with one of the frontend's own images. The
  seeded trending pieces have Cloudinary-style photo URLs (`res.cloudinary.com/vasukriti-e2e/…`),
  so the home page and product cards take the Cloudinary loader path real data takes; the tests
  answer those URLs with the frontend's image of the same file name (`fixtures.ts`). **Razorpay**: the backend gets a stub client; in the browser the tests define
  `window.Razorpay` themselves (`checkout-online.spec.ts`), so the real script never loads.
- **Blocked hosts**: every test aborts requests to `onrender.com`, `vasukriti.store` and
  `checkout.razorpay.com`.
- **Shiprocket**: never reached. The first backend has no Shiprocket settings (the shop as
  before); the second answers every Shiprocket call with the fake, and `shiprocket.spec.ts` sends
  the browser's API calls there (`viaShiprocket`: `page.route` with a changed URL). Its PIN codes:
  194101 has no courier, 799001 no cash on delivery, 560100 a low wallet on the first booking. The
  tests send tracking updates to its webhook with the run's dummy token (`E2E_SHIPROCKET_WEBHOOK_TOKEN`).
- **Address lookups**: the backend runs with `LOCATION_LOOKUP=off`, so it never calls India Post
  or OpenStreetMap: `/api/location/*` answers 503, as when those services are down. Tests that
  need an answer stub the browser's call to `/api/location/...` (`journey.spec.ts`).

## Writing tests

- Import `test`, `expect` and the helpers from `fixtures.ts`.
- Each test has its own client IP (`X-Forwarded-For`), so the API's per-IP rate limits
  (5 registrations an hour, 10 orders an hour) never cross tests.
- The seed (`stack/seed.js`) is read-only for tests: specs count on its 15 products, 5
  categories, coupons and settings. A test that orders, changes stock or edits a product creates
  its own with `createProduct()`; those go into the "Gift Sets" category.
- Guest orders are limited per email and per phone (3 open, 5 an hour), across tests: give each guest
  order its own `uniqueEmail()` and phone (`uniquePhone()` in `guest-checkout.spec.ts`).
- Sign in with `signIn(context, await registerCustomer(api))` (or `adminLogin`/`staffLogin`), and
  fill the cart with `fillCart()`, instead of clicking through login and product pages.
- No retries: a flaky test is fixed, not retried. The suite runs with reduced motion.

## Specs

| Spec | Covers |
|---|---|
| `home` | the three occasion tiles with loaded photos (Cloudinary ones included), every CMS section, CMS-empty and API-down fallbacks, no removed claims or returns promise, footer contact from Settings, trending flag, promo bar on scroll |
| `navigation` | mega menu, price bands, phone menu and bottom bar, every category link, footer links |
| `search` | live results, results page, no match, special characters, case, retired products |
| `shop` | listing, pagination, single and multi-category filters, sort, price, empty and error states |
| `product` | gallery, quantity and stock caps, stock 1, sold out, related, reviews, tabs, share, title and Open Graph tags, not found, wishlist as guest and signed in, discounted and compare-at prices |
| `cart` | add, update, remove, stock caps, persistence, drawer totals, GST included, shipping threshold; the bag following later price, discount and stock changes, sold-out and retired pieces, and an unreachable shop |
| `coupons` | valid, wrong case, follows the cart, removed, unknown, expired, used up, below minimum, a guest's coupon |
| `auth` | register (plus-address, validation), login, wrong password, redirect back, open-redirect, logout, token refresh, a refresh that fails with 503, 429 or no network (never a logout), server faults, the guest bag after signing in, rate limit, forgot and reset password, verify email |
| `account` | profile, email change with password, password change, addresses CRUD, default, IDOR |
| `checkout-cod` | totals equal the server quote, order, thank-you, history, stock taken, last piece refused, saved address by keyboard; back button through the steps, reload, double tap, unreachable shop, server fault, slow order, quote retry, unverified email |
| `guest-checkout` | the checkout start (Continue as guest first, Sign in, the bag kept), a guest COD order (email checked, review, thank-you with the private link, kept on reload, the email with it, the order page with Buy again), a guest online payment (create-order and verify send the order id and link token only), the order limit message, a reload staying a guest checkout and Sign in returning signed in, creating an account from the thank-you page (the order joins on the next sign-in), Find my order (same answer either way, the emailed link works), a broken link, a guest coupon, the admin Guest view and resend |
| `checkout-online` | create-order body is only `orderId`, verify 200 / 202 / 409, dismissed window, failure |
| `orders` | detail, list, another customer's order, unknown ids, awaiting payment, cancelled, delivered |
| `reviews` | guest login link, moderation, duplicates, validation, helpful |
| `pages` | contact from Settings, empty fields hidden, contact form, policies, returns, old policy URLs, FAQ, about, 404 |
| `design` | the Emerald Darbar storefront: content with reduced motion and with motion (scroll reveals never hide it), the 3D stage never loading before attention and falling back to the photographs, category medallions, colourway swatches, and the full journey through the pages: search, add to bag, bag, checkout with COD, thank-you |
| `admin` | dashboard, products CRUD and re-activation, uploads (JPEG yes, SVG no), categories, order status moves, tracking, coupons, customers, users, inventory, review moderation, CMS, settings (and a changed address on the contact page); staff limits; customer and guest refused; no native alert or confirm anywhere |
| `admin-journeys` | toasts on every page, in-page delete confirmation (cancel, Escape, confirm), a product created with three images and edited, inline form errors, a large photo shrunk before upload, a refused upload and a failed token refresh that keep the admin signed in, an order found and confirmed; on a phone, the menu drawer and no admin page wider than 360 px |
| `overlays` | the bag drawer, search dialog and phone menu answer the tap within 100 ms (painted within 200, open within 450); their shells when the code has not arrived; reduced motion |
| `responsive` | every storefront page at 320, 768 (phone project), 1024 and 1920 px (desktop project): no sideways scrolling, main content visible, main button not covered |
| `journey` | the UX pass: the "Added to your bag" panel (persistent, View bag, Checkout, from a card, stock limits), the phone buy bar and checkout bar, the full-screen photo viewer (fits the screen, no page scroll, click, wheel, double-tap, pinch, swipe, keyboard, focus), phone numbers with a country code (+91 default, an international one, pasted numbers), email checks, PIN code autofill (stubbed) and the lookup being down, "use my current location" (geolocation mocked; the point sent in a POST body), the checkout keeping a new address, no overflow at 360 to 430 px |
| `shiprocket` | without Shiprocket: Settings dates, no PIN check, COD at checkout, the admin's "not set up" note and manual tracking, no sync button; with it (second backend): the product page PIN check (dates and COD, no COD, not delivered, remembered), checkout stopping a PIN no courier serves and turning COD off where none, the admin panel (create, couriers, book, AWB, label and manifest links, a tracking update, Refresh all), a failed booking and booking again, cancelling the shipment after an in-page confirmation, and tracking on the signed-in order page and the guest private link |
| `accessibility` | axe-core WCAG 2.1 A/AA on key pages, keyboard use of header, cart drawer, cart and a whole checkout |

The scenarios these cover, with the expected result of each, are listed in [TEST-PLAN.md](TEST-PLAN.md).

### Measuring by hand

With a stack up (`node stack/stack.js`):

- `node scripts/measure-overlays.mjs` times the overlays opening, as a desktop and as a phone
  slowed 4x on Slow 4G, first and later openings (`ONLY=phone:bag` for one).
- `node scripts/responsive-audit.mjs --shots --full` checks every page at ten sizes (sideways
  scrolling, tap targets under 44 px, text under 12 px, stretched photos, a covered page end) and
  saves screenshots to `.impeccable/qa/responsive/`.

### Waiting on an owner decision (`test.fixme`)

- `pages`: the contact page shows fixed business hours that are not in Settings.
- `admin`: the dashboard's "Total Orders" counts only orders that already count as revenue.
