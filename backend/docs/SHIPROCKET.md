# Shipping with Shiprocket

The shop can book couriers through Shiprocket, follow each parcel until it is delivered, and tell
shoppers whether it delivers to their PIN code. Until the settings below are on the server, none of
this shows: the shop works exactly as it did before (the delivery window from admin Settings, and
tracking typed in by hand).

Code: `src/utils/shiprocket.js` (the API client), `src/utils/shipments.js` (shipments and
tracking), `src/utils/deliveryCheck.js` (the PIN code check), `src/controllers/shippingController.js`
(routes under `/api/shipping`). Shiprocket's API documentation: https://apidocs.shiprocket.in

## 1. In Shiprocket

1. **Account and wallet.** Finish Shiprocket's sign-up and KYC, and recharge the wallet: booking a
   courier charges it, and a booking is refused when the balance is below Shiprocket's minimum.
2. **Pickup address.** In Shiprocket's settings, add your pickup address (the menu is called
   pickup addresses; its exact place in the panel may differ). Note two things: the **nickname**
   you give it (for example `Home`) and its **PIN code**.
3. **API user.** Settings → API → Configure → API Users → Add New API User.
   - Give it its own email address, not the one you sign in to Shiprocket with.
   - Select the modules **Orders**, **Courier** and **Shipments** (nothing else is needed).
   - Shiprocket emails the API user's password to your account's registered email.
   - Do not limit the API user to IP addresses unless your Render service has fixed outbound
     addresses (to check with Render for your plan): a free-tier service's address can change.
4. **A webhook token.** Make a long random token on your computer, for example
   `openssl rand -hex 32`. It must be at least 24 characters. Keep it for steps 2 and 5.

## 2. On Render (backend service → Environment)

Add these, then redeploy. Names only here; never put the values in the code or in Git.

| Name | What to put |
|---|---|
| `SHIPROCKET_EMAIL` | the API user's email (step 1.3) |
| `SHIPROCKET_PASSWORD` | the API user's password (from Shiprocket's email) |
| `SHIPROCKET_PICKUP_LOCATION` | the pickup address nickname, exactly as in Shiprocket (step 1.2) |
| `SHIPROCKET_PICKUP_PINCODE` | that pickup address's 6-digit PIN code |
| `SHIPROCKET_WEBHOOK_TOKEN` | the token from step 1.4 |
| `SHIPROCKET_CHANNEL_ID` | optional: a Shiprocket channel id to file orders under (leave it out for the default custom channel) |

After the redeploy, admin **Settings → Payment** lists "Shipping (Shiprocket)" and "Shiprocket
tracking updates (webhook)" as Configured.

## 3. The tracking webhook (Shiprocket → Settings → API → Webhooks)

- **URL:** `https://<your backend address>/api/shipping/webhook` (the Render address of the API,
  the same host the shop's `NEXT_PUBLIC_API_URL` points to).
- **Auth token type:** `x-api-key` (the default).
- **Token:** the same token as `SHIPROCKET_WEBHOOK_TOKEN`.
- Switch it on and save. Shiprocket saves the URL only after a test request gets a 200 answer; the
  shop answers 200 to that test (AWB 123456) and ignores it.

Things to know (from Shiprocket's webhook guide):

- **Shiprocket never resends a webhook** that failed, and it waits only 5 seconds. Render's free
  tier sleeps when idle and takes longer than that to wake, so some updates will be missed while it
  sleeps. Missed updates are caught up by the admin buttons **Refresh tracking** (one order) and
  the sync endpoint (`POST /api/shipping/sync`, up to 20 parcels still on their way). A paid
  instance that does not sleep, or a scheduled job calling the sync, removes the gap (see "Later").
- Shiprocket refuses webhook URLs that contain `shiprocket`, `kartrocket` or `localhost`, and asks
  not to use words like `sr` or `kr` in the URL. **Not confirmed:** whether a host name such as
  `vasukriti-…` (it contains the letters "kr") is refused. If Shiprocket refuses the URL, use a
  custom domain for the API without those letters, or rely on Refresh tracking.

## 4. Admin Settings → Shipping → Shiprocket

- **Days to pack an order** (default 1): added to the courier's estimate in the dates shoppers see.
- **Book the shipment when an order is confirmed** (default off): when on, confirming an order
  books the recommended courier, the pickup and the label by itself (charging the wallet). A
  failure is shown on the order with Resume.
- **Parcel for pieces without their own weight or size** (defaults 100 g a piece, 50 g packaging,
  box 15 × 12 × 6 cm): check these against a real packed parcel. Each product can have its own
  weight (grams) and parcel size (cm) in the product form; couriers charge on the larger of the
  real and the volumetric weight, so correct sizes keep the price right.

## 5. Try it with one real order

Shiprocket has no test environment: every call acts on your real account.

1. Place a cash-on-delivery order on the shop to your own address.
2. In the admin, open the order → **Create shipment**. Check the couriers and prices shown.
3. Choose one → **Book courier, pickup and label**. Open **Label (PDF)** and check the address,
   the amount to collect (it should be the order total) and the weight.
4. If you do not want to send it, press **Cancel shipment**: before pickup Shiprocket cancels the
   booking and credits the charge back to the wallet.

## What each admin button does

| Button | What happens |
|---|---|
| Create shipment | Creates the order in Shiprocket (under the shop's order number) and lists the couriers that deliver there, with price and estimate. Refused for cancelled or delivered orders and for online orders not yet paid. |
| Book courier, pickup and label | Books the chosen courier (AWB, charged to the wallet), asks it to collect the parcel, and makes the label and manifest. The order moves to Processing. Each step is saved as it succeeds. |
| Resume | Shown when a step failed (for example a low wallet): carries on from that step, without repeating a step that already happened. |
| Label (PDF), Manifest (PDF) | Shiprocket's files to print and stick on the parcel / hand to the courier. |
| Refresh tracking | Asks Shiprocket for the latest scans now (for updates the webhook missed). |
| Cancel shipment | Before the courier has the parcel: cancels it in Shiprocket and credits the charge back. The order stays open; you can create a new shipment. |
| Order status → Cancelled | Also cancels the Shiprocket shipment first, while the courier does not have the parcel. Once it is picked up, cancelling is refused until the parcel comes back (RTO delivered), when cancelling puts the pieces back into stock. |

## What happens by itself

| Shiprocket says | The order |
|---|---|
| Courier booked, pickup booked | Processing |
| Picked up, in transit, out for delivery | Shipped |
| Delivery attempt failed | Shipped, with a note for you (the courier usually tries again; act in Shiprocket's NDR page if needed) |
| Delivered | Delivered, with the delivery date |
| Coming back (RTO), back with you (RTO delivered) | Shipped, with a note; once back, you may cancel the order |
| Lost, damaged, destroyed | Shipped, with a note to raise a claim in Shiprocket |

Tracking never marks a payment as received and never changes a price. A delivered cash-on-delivery
order stays "payment pending" until you mark the cash received (Shiprocket's COD remittance is not
connected). Customers see the courier, the tracking number with a link to the courier's tracking
page, the expected date and each scan, on their order page and on a guest's private order link.

Shoppers: the product page offers "Check delivery to your PIN code", and the checkout checks the
address's PIN code: no courier means the order cannot be placed; no COD there means COD is turned
off with the reason. Placing an order checks again on the server. If Shiprocket cannot be reached at
that moment, the order is still taken (and a warning logged), with the delivery window from Settings.

## Security

- The API password and the webhook token live only in Render's environment; the admin pages show
  only whether each is set. The token Shiprocket sends is compared in constant time; a wrong or
  missing token gets 401, and until a token is set the webhook does not exist (404).
- Logs never contain the API password, Shiprocket's token, customers' names, phones or addresses,
  or Shiprocket's error text. Courier notes can contain phone numbers: long numbers are hidden
  before anything is stored, and customers never see the courier's free text.
- Label and manifest links (they show the customer's address) are only in the admin panel.

## Later

- **Emails** for "shipped" and "delivered": the place for them is `src/utils/shippingNotifications.js`.
- **A scheduled sync**: a cron service (Render cron job, or an external scheduler) calling a sync
  every 30–60 minutes. `POST /api/shipping/sync` needs an admin login today; a scheduler would need
  its own token-protected route.
- **COD remittance**, returns and NDR actions, multi-box parcels, international shipping: not built.
