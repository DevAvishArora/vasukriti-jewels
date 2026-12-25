/**
 * Guest checkout on the browser side: the private order link, and what the thank-you page keeps.
 *
 * A guest order opens with its id and a secret token (backend utils/guestAccess.js). The link
 * carries both after '#' (/order-status#<id>.<token>): a browser never sends the part after '#'
 * to any server, so the token stays out of the web host's logs and Referer headers. Pages read it
 * from location.hash and send it in a JSON body.
 */

export interface GuestAccess {
  orderId: string;
  token: string;
}

/** What the thank-you page needs after a reload: the link, and the details to create an account. */
export interface RememberedGuestOrder extends GuestAccess {
  orderNumber: string;
  email: string;
  name: string;
}

const ORDER_ID = /^[a-f0-9]{24}$/i;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const LAST_ORDER_KEY = 'vk-guest-order';
const GUEST_MODE_KEY = 'vk-guest-checkout';

/** The order id and token in a link's fragment ('#<id>.<token>'), or null when it is not one. */
export function parseGuestLink(hash: string | null | undefined): GuestAccess | null {
  const text = (hash ?? '').replace(/^#/, '').trim();
  const dot = text.indexOf('.');
  if (dot < 0) return null;
  const orderId = text.slice(0, dot);
  const token = text.slice(dot + 1);
  return ORDER_ID.test(orderId) && TOKEN.test(token) ? { orderId, token } : null;
}

/** The private link's path on this site. */
export function guestLinkPath({ orderId, token }: GuestAccess): string {
  return `/order-status#${orderId}.${token}`;
}

/** The private link in full, to copy or bookmark. */
export function guestLinkUrl(access: GuestAccess, origin = globalThis.window?.location.origin ?? ''): string {
  return `${origin}${guestLinkPath(access)}`;
}

/**
 * Keeps the last guest order for this tab (sessionStorage: gone when the tab closes), so a reload
 * of the thank-you page still shows its link.
 */
export function rememberGuestOrder(order: RememberedGuestOrder): void {
  try {
    globalThis.window?.sessionStorage.setItem(LAST_ORDER_KEY, JSON.stringify(order));
  } catch {
    // Private browsing without storage: the link is still in the page's address
  }
}

/** The guest order remembered for this tab, if it is the one asked for. */
export function recallGuestOrder(orderId: string): RememberedGuestOrder | null {
  try {
    const raw = globalThis.window?.sessionStorage.getItem(LAST_ORDER_KEY);
    if (!raw) return null;
    const order = JSON.parse(raw) as RememberedGuestOrder;
    return order?.orderId === orderId && parseGuestLink(`${order.orderId}.${order.token}`) ? order : null;
  } catch {
    return null;
  }
}

/** Whether the shopper chose "Continue as guest" in this tab. */
export function isGuestCheckout(): boolean {
  try {
    return globalThis.window?.sessionStorage.getItem(GUEST_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setGuestCheckout(on: boolean): void {
  try {
    if (on) globalThis.window?.sessionStorage.setItem(GUEST_MODE_KEY, '1');
    else globalThis.window?.sessionStorage.removeItem(GUEST_MODE_KEY);
  } catch {
    // No storage: the choice lasts until the page is reloaded
  }
}

/** Subscribes to the page's '#' changing (for useSyncExternalStore). */
export function subscribeToHash(onChange: () => void): () => void {
  globalThis.window.addEventListener('hashchange', onChange);
  return () => globalThis.window.removeEventListener('hashchange', onChange);
}
