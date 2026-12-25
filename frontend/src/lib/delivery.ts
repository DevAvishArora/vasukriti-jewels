/**
 * Delivery dates from the window the owner sets in admin Settings (shipping.estimatedDeliveryDays,
 * in days after ordering). Shown as dates, not as a number of days: shoppers read a date as the
 * promise (Baymard Institute, "Use 'Delivery Date' Not 'Shipping Speed'").
 *
 * Nothing is shown when Settings hold no usable window: the shop never invents a promise.
 */

export interface DeliveryDays {
  min?: unknown;
  max?: unknown;
}

const wholeDays = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 60 ? Math.round(value) : null;

/** The window in days, or null when Settings hold none (or hold text, as old seeds did). */
export function deliveryDays(days: DeliveryDays | null | undefined): { min: number; max: number } | null {
  const min = wholeDays(days?.min);
  const max = wholeDays(days?.max);
  if (min === null && max === null) return null;
  const low = min ?? max ?? 0;
  return { min: low, max: Math.max(low, max ?? low) };
}

const addDays = (from: Date, n: number) => new Date(from.getTime() + n * 24 * 60 * 60 * 1000);

const short = (date: Date) =>
  date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const long = (date: Date) =>
  date.toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Kolkata' });

/** "Mon, 29 Dec – Fri, 2 Jan" for an order placed at `from`, or null without a window. */
export function deliveryRange(from: Date, days: DeliveryDays | null | undefined): string | null {
  const window = deliveryDays(days);
  if (!window) return null;
  const first = short(addDays(from, window.min));
  const last = short(addDays(from, window.max));
  return first === last ? first : `${first} – ${last}`;
}

/** "29 December 2026 to 2 January 2027", for an order page; null without a window. */
export function deliveryRangeLong(from: Date, days: DeliveryDays | null | undefined): string | null {
  const window = deliveryDays(days);
  if (!window) return null;
  const first = long(addDays(from, window.min));
  const last = long(addDays(from, window.max));
  return first === last ? first : `${first} to ${last}`;
}
