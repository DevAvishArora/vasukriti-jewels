# Storefront test plan

Every customer scenario, what must happen, and the automated test that checks it. `e2e:` files are
in `e2e/tests/` (run as a phone and as a desktop), `backend:` files in `backend/test/`, `unit:` files
in `frontend/test/`. A scenario with no automated test says why. The admin panel has its own specs.

## Browse

| Area | Scenario | Expected | Test |
|---|---|---|---|
| Home | Every CMS section shows | Hero, promo bar, categories, featured, new arrivals, trending, story, why-us, testimonials, from the database | e2e: home |
| Home | CMS empty, API down | Page still renders, server-rendered sections survive a dead API | e2e: home |
| Home | Owner rules | No removed claim, no returns promise, footer contact only from Settings | e2e: home |
| Home | Category medallion | Opens the shop filtered to it | e2e: design |
| Navigation | Mega menu, price bands, About menu | Categories from the API; each band finds products | e2e: navigation |
| Navigation | Phone menu and bottom bar | Opens, lists every category, closes on a link; bar reaches shop and account | e2e: navigation |
| Navigation | Every category and footer link | Finds products / opens | e2e: navigation |
| Shop | Listing and pagination | 12 a page, API total, Previous/Next | e2e: shop |
| Shop | Category filter (one, two, untick) | Only those categories; all again when cleared | e2e: shop |
| Shop | Price filter, availability | Every card inside the range; sold-out cards say so | e2e: shop, responsive |
| Shop | Sort (price, newest, name) | Order follows the sort, from the URL too | e2e: shop |
| Shop | Empty category, no match | Empty state, Clear All Filters recovers | e2e: shop, responsive |
| Shop | Unknown category or sort, API failure | No crash; an error message, never "No products found" | e2e: shop |
| Shop | Add from a card | Added without opening the product; the "Added to your bag" panel confirms it | e2e: shop, journey |
| Search | Live results, results page | Matches as you type; Enter opens every match | e2e: search |
| Search | No match, special characters, case | Says so; characters searched as text; case and spaces ignored | e2e: search |
| Search | Retired products, recent searches | Never found; recent searches remembered | e2e: search |

## Product

| Area | Scenario | Expected | Test |
|---|---|---|---|
| Product | Details, GST and shipping line | Name, price incl. GST, description, owner-kept claim | e2e: product |
| Product | Gallery and full screen | Next, previous, thumbnails, swipe; full screen fits the screen with no page scroll; click, wheel, double-tap and pinch zoom; swipe and arrows change photo; focus trapped and returned; still with reduced motion | e2e: product, journey |
| Product | Phone buy bar | Price and Add to bag fixed at the foot of the screen in the bottom bar's place; the confirmation sits above it | e2e: journey, responsive |
| Product | Delivery dates | "Usually delivered" dates from the window in admin Settings, near the button; none without a window | unit: phone-email (delivery) |
| Product | 3D view | Never loads before attention or with reduced motion; falls back to photos | e2e: design |
| Product | Colourway switch | Swatch opens the same design in another colour | e2e: design |
| Product | Quantity vs stock | Stops at stock; stock 1 once; sold out cannot be added | e2e: product |
| Product | Discounted piece | Selling price, price before struck through, % off; bag charges the selling price | e2e: product, unit: cart-pricing |
| Product | Compare-at price of 0 | Nothing struck through, no "0% OFF", no stray "0" in the wishlist | e2e: product, unit: cart-pricing |
| Product | Wishlist as a guest | Saves, and a second tap removes | e2e: product |
| Product | Wishlist signed in | Saves, shows on the wishlist page, removed there | e2e: product |
| Product | Share | WhatsApp link, copy link | e2e: product |
| Product | Reviews list and posting rules | Approved only; guest asked to log in; one per shopper; rating and comment needed; helpful | e2e: reviews, product |
| Product | Not found, retired | "Product not found"; retired never shown | e2e: product |
| Product | Title and share preview | Name the product | e2e: product |

## Bag

| Area | Scenario | Expected | Test |
|---|---|---|---|
| Bag | Added to your bag | A panel with the piece, the bag's pieces and subtotal, free-shipping distance, View bag (opens the drawer) and Checkout; persistent until closed, Escape, the bag opened or a page change; never takes focus | e2e: journey |
| Bag | Phone checkout bar | The total and Checkout fixed at the foot of the screen | e2e: journey, responsive |
| Bag | Add, change quantity, remove | Totals follow; counted in pieces; last item leaves the empty state | e2e: cart |
| Bag | Quantity at stock | Stepper stops (page and drawer) | e2e: cart |
| Bag | Reload, new tab | Bag kept (it lives in the browser) | e2e: cart |
| Bag | Sign in with a guest bag | The same bag after logging in (bags are per device: nothing to merge) | e2e: auth |
| Bag | Logout | Bag kept | e2e: auth |
| Bag | Price changed after adding | Today's price shown, the shopper told; the checkout charges it | e2e: cart |
| Bag | Discount added after adding | Bag price drops to the server's price | e2e: cart |
| Bag | Stock fell after adding | Quantity capped, the shopper told | e2e: cart |
| Bag | Sold out after adding | Line kept and marked; checkout button waits until it is removed | e2e: cart |
| Bag | Piece retired after adding | Taken out, the shopper told | e2e: cart |
| Bag | Shop unreachable | Saved bag shown, nothing lost | e2e: cart |
| Bag | Drawer totals | Same subtotal, GST included, shipping rule from Settings; today's price | e2e: cart |
| Bag | Drawer speed | In the page within 100 ms of the tap, first frame painted within 200 ms, fully open within 450 ms, every opening | e2e: overlays |
| Bag | Drawer before its code arrives | Shell at once, then the drawer carrying on the slide; focus returns to the bag button | e2e: overlays |
| Bag | GST and rupee arithmetic | GST inside the total, never added; amounts add up | e2e: cart |

## Checkout

| Area | Scenario | Expected | Test |
|---|---|---|---|
| Checkout | Signed out | A choice: Continue as guest (first) or Sign in (and Google when set up); the bag is kept; Sign in comes back to the checkout | e2e: cart, journey, guest-checkout |
| Guest | Order with COD | Email checked as at registration, the address form with PIN and location help, review shows the email, the server's total; thank-you with the order number and a private link (kept on reload), and an email with it | e2e: guest-checkout, backend: guest-checkout |
| Guest | Pay online | Create-order and verify send the order id and the link token, never an amount; every payment check as for accounts; the webhook pays a guest order | e2e: guest-checkout, backend: guest-checkout |
| Guest | Limits | At most 3 open unpaid orders and 5 an hour per email and per phone, 10 an hour per address, counted again after the order exists; one plain message; the bag kept | e2e: guest-checkout, backend: guest-checkout |
| Guest | Private link | /order-status#id.token opens the order (status, pieces, delivery estimate, Buy again); a made-up, expired or someone else's link opens nothing; the token is never in a URL a server sees or a log | e2e: guest-checkout, backend: guest-checkout |
| Guest | Find my order | Email and order number: the same answer either way; when they match, a new link by email (5 an hour per email) | e2e: guest-checkout, backend: guest-checkout |
| Guest | An account afterwards | Create an account (or Google) from the thank-you page; the order joins it only once the account's email is confirmed and equals the order's; registering alone links nothing | e2e: guest-checkout, backend: guest-checkout |
| Guest | Coupons | Usable in the bag; once-per-customer counts the email and the phone, so changing one of them is refused | e2e: coupons, guest-checkout, backend: guest-checkout |
| Guest | The shop's side | Orders list and detail say Guest with the email and phone; the link can be emailed again; an unpaid online guest order cannot ship | e2e: guest-checkout, backend: guest-checkout |
| Checkout | Empty bag | Sent to the bag | e2e: checkout-cod |
| Checkout | Address validation | Bad phone and pincode refused on the page; the server refuses them too | e2e: checkout-cod, backend: phone-fields |
| Checkout | New address kept | "Save this address to my account" ticked by default; the address is in the account after Continue | e2e: journey |
| Address | Phone with country code | India +91 by default, searchable country list, pasted "+44 ..." moves the country, mobile numbers only, stored as E.164; old 10-digit numbers accepted | e2e: journey, unit: phone-email, backend: phone-fields |
| Address | PIN code autofill | Six digits fill city and state and offer the post offices; a typed city is kept; lookup down: a message, typed by hand | e2e: journey, backend: location |
| Address | Use my current location | Fills street, area, city, state and PIN; permission refused, failed lookup and a point outside India explained; the point goes in a POST body, never a URL or a log | e2e: journey, backend: location |
| Checkout | Saved addresses | Default pre-filled; chosen with the keyboard | e2e: checkout-cod |
| Checkout | COD end to end | Totals equal the server quote; order placed, listed, stock taken | e2e: checkout-cod, design |
| Checkout | Last piece, two buyers | Second buyer told it has gone | e2e: checkout-cod |
| Checkout | Online payment to the gateway | Create-order sends only our id; 200 / 202 / 409; dismissed window; failure; no second order | e2e: checkout-online |
| Checkout | Coupon valid | Charged at checkout, follows the bag | e2e: checkout-cod, coupons |
| Checkout | Coupon invalid, expired, used up, below minimum, turned off | Refused with the reason | e2e: coupons, backend: routes-coupons |
| Checkout | Totals and GST text | Server quote; "Includes ₹x GST"; shipping below the threshold | e2e: checkout-cod |
| Checkout | Double tap on Place Order | One order | e2e: checkout-cod |
| Checkout | Back button | Steps back through Review, Payment, Shipping keeping the form; page Back too; reload starts at the address | e2e: checkout-cod |
| Checkout | Shop unreachable on ordering | Clear message, bag and session kept, retry places one order | e2e: checkout-cod |
| Checkout | Server fault (500) | Server's message, bag kept | e2e: checkout-cod |
| Checkout | Slow order | "Still placing your order" after 6 s, then the thank-you page | e2e: checkout-cod |
| Checkout | Total cannot be worked out | Message on every step, Try again, ordering waits | e2e: checkout-cod |
| Checkout | Email not verified | Asked to verify; Place Order disabled | e2e: checkout-cod |
| Checkout | COD turned off or out of range | COD refused with the reason | backend: quote, orders |
| Thank-you | After ordering | Order number, total adds up, bag emptied | e2e: checkout-cod |
| Delivery | Shiprocket not set up | Product page shows the Settings dates and no PIN check; checkout shows no delivery line; orders to any PIN code are taken; admin says shipping is not set up and manual tracking still ships | e2e: shiprocket, backend: shiprocket |
| Delivery | PIN check on the product page | Dates from the couriers plus the packing days, COD available or not, or "we do not deliver to this PIN code yet"; the last PIN is checked again on the next visit | e2e: shiprocket, backend: shiprocket |
| Delivery | PIN no courier serves | Checkout stops with Change address; Review and Place order stay disabled; the server refuses the order (signed-in and guest) before taking stock | e2e: shiprocket, backend: shiprocket |
| Delivery | PIN without COD | COD shows the reason and cannot be reviewed; online payment works; the server refuses a COD order there | e2e: shiprocket, backend: shiprocket |
| Delivery | Shiprocket down | The Settings window stands in; the order is taken (fails open) and a warning logged | backend: shiprocket |
| Tracking | Order pages (account and guest link) | Before shipping a plain sentence; then courier, tracking number, courier link, expected date and scans in the shop's own words (never the courier's notes) | e2e: shiprocket, backend: shiprocket |

## Account

| Area | Scenario | Expected | Test |
|---|---|---|---|
| Register | New shopper, plus-address, validation, duplicate | Signed in; refused before sending (email checked with the server's isEmail, under the field); server message | e2e: auth, journey |
| Verify email | Good, bad and missing token | Confirmed; reason shown; link incomplete | e2e: auth, backend: routes-auth |
| Login | Success, wrong password, empty fields | Goes home; message that does not reveal the account | e2e: auth |
| Login | Redirect back, open redirect | Back to the page asked for; other sites ignored | e2e: auth |
| Password | Forgot and reset | Mail link, new password works; unknown email same answer; used or forged token refused | e2e: auth |
| Profile | Edit name and phone, cancel, email change | Saved (phone as E.164); thrown away; current password needed | e2e: account |
| Password | Change | Old one stops working; wrong current refused; mismatch caught | e2e: account |
| Addresses | Add, edit, default, delete, decline delete | CRUD works; first is default | e2e: account |
| Addresses | Validation, another customer | Bad phone/pincode caught on the page and the server; IDOR refused | e2e: account, backend: phone-fields |
| Account | Sections on a phone | A row of tabs under the title (no floating menu button) | e2e: account |
| Orders | History and detail | Items, address, total, delivery window | e2e: orders |
| Orders | Awaiting payment, cancelled, delivered | Each says so | e2e: orders |
| Orders | Another customer's, unknown id, guest | Not shown; not found; login | e2e: orders |
| Orders | Customer cancels an order | Not offered in the shop today: needs an owner decision | none |
| Logout | From header or menu | Session ends, bag kept | e2e: auth |

## Content, session and errors

| Area | Scenario | Expected | Test |
|---|---|---|---|
| Contact | Fields from Settings | Only the fields Settings holds; form sends and validates (email, optional phone) on the page and on the server | e2e: pages, journey, backend: phone-fields |
| Contact | Business hours | Waiting on the owner (fixed text, not in Settings) | e2e: pages (fixme) |
| Policies | Every policy, old URLs | Open with contact from Settings; old pages redirect | e2e: pages |
| Policies | No returns | Says plainly that returns are not offered | e2e: pages, home |
| FAQ, about | Published content | Drafts hidden, search filters | e2e: pages |
| 404 | Unknown address, unknown policy | 404 with the shop around it and a way back | e2e: pages |
| Session | Expired access token | Refreshed silently | e2e: auth |
| Session | Refresh fails with 503, 429 or no network | Still signed in, tokens kept, carries on once the shop answers | e2e: auth |
| Session | 5xx or network error on an ordinary request | Never a logout | e2e: auth |
| Session | Refresh token invalid | Session ends, asked to log in | e2e: auth |
| Rate limit | Too many logins | Friendly message | e2e: auth |
| Data | Real records (no category, arrays where strings were) | Pages render | Vercel-like build against the dev API (manual, see report) |

## Accessibility, responsiveness and speed

| Area | Scenario | Expected | Test |
|---|---|---|---|
| A11y | Key pages | No axe-core WCAG 2.1 A/AA violation | e2e: accessibility |
| A11y | Keyboard: header, drawer, checkout | Reachable in order, visible focus, focus trapped in the drawer, Escape closes, whole COD order by keyboard | e2e: accessibility |
| A11y | Search dialog focus | Opens with the field focused, Escape returns focus | e2e: accessibility, overlays |
| A11y | Reduced motion | Content shown, no 3D, overlays open without sliding, the photo viewer does not slide | e2e: design, overlays, journey |
| Responsive | Every page at 320, 768, 1024, 1920 | No sideways scrolling (measured against the screen, as a phone zooms a too-wide page out), main element visible | e2e: responsive |
| Responsive | Main button on a phone | Not covered by the bottom bar | e2e: responsive |
| Responsive | 360, 390, 412, 430 px | No sideways scrolling with the bars, the panel and the country list open | e2e: journey |
| Responsive | Ten sizes, tap targets, text size, stretched images | No overflow, 44 px targets, no text under 12 px | scripts/responsive-audit.mjs (run by hand) |
| Speed | Search dialog and phone menu | In the page within 100 ms of the tap, painted within 200 ms | e2e: overlays |
| Speed | A slow phone that taps before the code | Shell at once; typed search carried on | e2e: overlays |
| Speed | Timings on a throttled phone | Before/after table | scripts/measure-overlays.mjs (run by hand) |
