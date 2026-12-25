/**
 * Delivery to a PIN code, and order tracking, on the browser side.
 *
 * The delivery check asks the server (POST /shipping/serviceability, backend utils/deliveryCheck.js),
 * which asks Shiprocket when it is set up and otherwise answers the delivery window from admin
 * Settings. The storefront offers the PIN check only when public settings say `deliveryCheck`:
 * without Shiprocket the shop looks exactly as it did before.
 *
 * Dates are shown as dates, not as a number of days (lib/delivery.ts), and only what the server
 * answered: the shop never invents a promise.
 */

export interface DeliveryCheck {
  configured: boolean;
  source: 'shiprocket' | 'settings';
  /** Shiprocket is set up but could not be asked: the Settings window stands in. */
  fallback: boolean;
  pincode: string;
  /** null when not known (Shiprocket off or down). */
  serviceable: boolean | null;
  cod: { available: boolean | null; reason: string | null };
  estimate: { minDays: number; maxDays: number } | null;
  message: string | null;
}

export interface DeliveryLine {
  product: string;
  quantity: number;
}

export const PINCODE = /^[1-9]\d{5}$/;

/** The body of POST /shipping/serviceability (at most 50 lines, quantities 1 to 100, as the API takes). */
export function deliveryCheckBody(pincode: string, items: DeliveryLine[] = []) {
  return {
    pincode,
    items: items.slice(0, 50).map(({ product, quantity }) => ({ product, quantity: Math.min(100, Math.max(1, Math.round(quantity) || 1)) })),
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const shortDate = (date: Date) =>
  date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/** "Mon, 29 Dec – Wed, 31 Dec" from today, or null without an estimate. */
export function estimateRange(estimate: DeliveryCheck['estimate'], from: Date = new Date()): string | null {
  if (!estimate) return null;
  const first = shortDate(new Date(from.getTime() + estimate.minDays * DAY_MS));
  const last = shortDate(new Date(from.getTime() + estimate.maxDays * DAY_MS));
  return first === last ? first : `${first} – ${last}`;
}

const LAST_PIN_KEY = 'vk-delivery-pin';

/** The PIN code the shopper last checked on this device, so the product page can answer at once. */
export function rememberedPincode(): string {
  try {
    const value = globalThis.localStorage?.getItem(LAST_PIN_KEY) ?? '';
    return PINCODE.test(value) ? value : '';
  } catch {
    return '';
  }
}

export function rememberPincode(pincode: string): void {
  try {
    if (PINCODE.test(pincode)) globalThis.localStorage?.setItem(LAST_PIN_KEY, pincode);
  } catch {
    // Private mode: nothing is remembered
  }
}

/** Tracking as the customer's order pages receive it (backend customerTracking). */
export interface OrderTracking {
  courierName: string | null;
  awb: string;
  trackUrl: string | null;
  expectedDelivery: string | null;
  status: string | null;
  statusLabel: string | null;
  deliveredAt: string | null;
  events: Array<{ label: string; location: string; at: string }>;
}

/** The Shiprocket shipment as the admin panel receives it (backend Order.shipment). */
export interface AdminShipment {
  attempt?: number;
  reference?: string;
  step: 'creating' | 'created' | 'awb_assigned' | 'pickup_requested' | 'label_ready' | 'done';
  srOrderId?: number;
  shipmentId?: number;
  awb?: string;
  courierId?: number;
  courierName?: string;
  trackUrl?: string;
  labelUrl?: string;
  manifestUrl?: string;
  pickupScheduledAt?: string;
  etd?: string;
  status: string;
  statusCode?: number;
  statusLabel?: string;
  attention?: string;
  lastError?: { step: string; message: string; at: string };
  timeline: Array<{ code?: number; label: string; location: string; activity?: string; at: string }>;
  cancelledAt?: string;
}

export interface CourierOption {
  id: number;
  name: string;
  rate: number | null;
  etaDays: number | null;
  etd: string | null;
  cod: boolean;
  rating: number | null;
}

/** Stages before the courier has the parcel: the shipment can still be cancelled. */
export const BEFORE_PICKUP = new Set(['created', 'booked', 'pickup_problem', 'cancel_requested']);

/** What each step of "Create shipment" means for the admin, for the progress line. */
export const STEP_LABEL: Record<AdminShipment['step'], string> = {
  creating: 'Creating the Shiprocket order',
  created: 'Choose a courier',
  awb_assigned: 'Courier booked: booking the pickup',
  pickup_requested: 'Pickup booked: making the label',
  label_ready: 'Label ready: making the manifest',
  done: 'Ready to hand over',
};
