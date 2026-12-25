/**
 * Shipping, tax and cash-on-delivery rules, read from GET /settings/public.
 *
 * This mirrors backend/src/utils/orderPricing.js exactly (same fallbacks, same rounding), so the
 * cart can show the numbers the server will charge before an order exists. The checkout asks the
 * server itself (POST /orders/quote) and shows its answer; these numbers are only the estimate
 * for pages that cannot ask, such as a guest's cart.
 */

import type { PublicContactSettings } from './contact';

export interface PublicSettings extends PublicContactSettings {
  tax?: { enabled?: boolean; gstRate?: number; includedInPrice?: boolean };
  shipping?: {
    enabled?: boolean;
    freeShippingThreshold?: number;
    defaultShippingCharge?: number;
    estimatedDeliveryDays?: { min?: number; max?: number };
  };
  /** Shoppers can check delivery to their PIN code (Shiprocket set up on the server). */
  deliveryCheck?: boolean;
  paymentGateways?: {
    cod?: { enabled?: boolean; minOrderAmount?: number; maxOrderAmount?: number };
    razorpay?: { enabled?: boolean };
  };
}

export interface PricingRules {
  shippingEnabled: boolean;
  freeShippingThreshold: number;
  shippingCharge: number;
  taxEnabled: boolean;
  taxRate: number;
  taxIncludedInPrice: boolean;
  codEnabled: boolean;
  codMinOrderAmount: number;
  codMaxOrderAmount: number;
}

/** The server's rules when no Settings document exists (orderPricing.js FALLBACK_RULES). */
export const FALLBACK_RULES: Readonly<PricingRules> = Object.freeze({
  shippingEnabled: true,
  freeShippingThreshold: 5000,
  shippingCharge: 200,
  taxEnabled: false,
  taxRate: 0,
  taxIncludedInPrice: false,
  codEnabled: true,
  codMinOrderAmount: 0,
  codMaxOrderAmount: Infinity,
});

const numberOr = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

export const roundMoney = (amount: number): number => Math.round((Number(amount) + Number.EPSILON) * 100) / 100;

/** The rules from public settings, falling back per field as the server does. */
export function pricingRulesFrom(settings: PublicSettings | null | undefined): PricingRules {
  if (!settings) return FALLBACK_RULES;
  const shipping = settings.shipping || {};
  const tax = settings.tax || {};
  const cod = settings.paymentGateways?.cod || {};
  return {
    shippingEnabled: shipping.enabled !== false,
    freeShippingThreshold: numberOr(shipping.freeShippingThreshold, FALLBACK_RULES.freeShippingThreshold),
    shippingCharge: numberOr(shipping.defaultShippingCharge, FALLBACK_RULES.shippingCharge),
    taxEnabled: tax.enabled === true,
    taxRate: numberOr(tax.gstRate, 0),
    taxIncludedInPrice: tax.includedInPrice === true,
    codEnabled: cod.enabled !== false,
    codMinOrderAmount: numberOr(cod.minOrderAmount, 0),
    codMaxOrderAmount: numberOr(cod.maxOrderAmount, Infinity),
  };
}

export interface OrderTotals {
  subtotal: number;
  discount: number;
  shippingCharge: number;
  tax: number;
  totalAmount: number;
}

/**
 * The order's totals, as the server computes them (orderPricing.js priceOrder).
 * Listed prices include GST: `tax` is the GST inside the discounted amount, shown as
 * "Includes ₹X GST", and is never added to the total.
 */
export function priceOrder({ subtotal, discount = 0 }: { subtotal: number; discount?: number }, rules: PricingRules): OrderTotals {
  const discounted = roundMoney(Math.max(0, subtotal - discount));
  const shippingCharge =
    !rules.shippingEnabled || subtotal >= rules.freeShippingThreshold ? 0 : roundMoney(rules.shippingCharge);
  const tax =
    rules.taxEnabled && rules.taxRate > 0 ? roundMoney(discounted - discounted / (1 + rules.taxRate / 100)) : 0;
  return { subtotal, discount, shippingCharge, tax, totalAmount: roundMoney(discounted + shippingCharge) };
}

/** The line under a total: how much GST the price already includes. */
export function gstIncludedLine(tax: number): string {
  return tax > 0 ? `Includes ${formatRupees(tax)} GST` : 'Prices include GST';
}

/** Why cash on delivery cannot be used for this total, or null when it can (orderPricing.js codRefusal). */
export function codRefusal(totalAmount: number, rules: PricingRules): string | null {
  if (!rules.codEnabled) return 'Cash on delivery is not available';
  if (totalAmount < rules.codMinOrderAmount) {
    return `Cash on delivery needs an order of at least ₹${rules.codMinOrderAmount}`;
  }
  if (totalAmount > rules.codMaxOrderAmount) {
    return `Cash on delivery is available for orders up to ₹${rules.codMaxOrderAmount}`;
  }
  return null;
}

/** A short line for the free-shipping rule, or null when shipping is always free or never free. */
export function freeShippingLine(rules: PricingRules): string | null {
  if (!rules.shippingEnabled) return 'Free shipping on every order';
  if (!Number.isFinite(rules.freeShippingThreshold)) return null;
  return `Free shipping on orders of ₹${rules.freeShippingThreshold.toLocaleString('en-IN')} or more`;
}

export const formatRupees = (amount: number): string =>
  `₹${amount.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/**
 * What a piece sells for: its price less its discount, rounded as the server rounds it
 * (orderController's line price). Computed here rather than read from `finalPrice`, which the API
 * leaves out of most answers (they are lean documents, without the model's virtuals).
 */
export function finalPriceOf(product: { price: number; discount?: number | null }): number {
  const price = Number(product.price) || 0;
  const discount = Number(product.discount) || 0;
  return discount > 0 ? roundMoney(price - (price * discount) / 100) : price;
}

/** The fields of a product the cart keeps up to date (GET /products/current). */
export interface CurrentProduct {
  _id: string;
  name: string;
  price: number;
  discount?: number;
  stock: number;
  [key: string]: unknown;
}

/** One way a bag line differed from the shop's current data. */
export type CartChange =
  | { kind: 'price'; name: string; from: number; to: number }
  | { kind: 'stock'; name: string; quantity: number; stock: number }
  | { kind: 'sold-out'; name: string }
  | { kind: 'gone'; name: string };

/**
 * Brings saved bag lines up to date with the shop: the current price (an admin may have changed
 * it, or a discount), the quantity capped at the current stock, and pieces no longer sold taken
 * out. A sold-out piece stays, marked by its stock of 0, so the shopper sees why it cannot be
 * ordered. Lines are matched by product id; `current` holds only the pieces still on sale.
 */
export function reconcileCart<L extends { product: { _id: string; name: string; stock?: number }; quantity: number; price: number }>(
  lines: L[],
  current: CurrentProduct[]
): { lines: L[]; changes: CartChange[] } {
  const byId = new Map(current.map((product) => [String(product._id), product]));
  const changes: CartChange[] = [];
  const next: L[] = [];
  for (const line of lines) {
    const fresh = byId.get(String(line.product._id));
    if (!fresh) {
      changes.push({ kind: 'gone', name: line.product.name });
      continue;
    }
    const price = finalPriceOf(fresh);
    const stock = Math.max(0, Math.floor(Number(fresh.stock) || 0));
    let quantity = line.quantity;
    if (price !== line.price) changes.push({ kind: 'price', name: fresh.name, from: line.price, to: price });
    if (stock === 0) {
      // Said once: a line already saved as sold out is not news
      if (line.product.stock !== 0) changes.push({ kind: 'sold-out', name: fresh.name });
    } else if (quantity > stock) {
      quantity = stock;
      changes.push({ kind: 'stock', name: fresh.name, quantity, stock });
    }
    next.push({ ...line, product: { ...line.product, ...fresh }, price, quantity });
  }
  return { lines: next, changes };
}

/**
 * How a piece's price is shown: what it sells for, the higher price struck through beside it
 * (its price before a discount, else a compare-at price the admin set) and the saving in percent.
 * `was` is null when there is nothing higher to show.
 */
export function priceDisplayOf(product: { price: number; discount?: number | null; comparePrice?: number | null }): {
  price: number;
  was: number | null;
  percentOff: number;
} {
  const price = finalPriceOf(product);
  const discount = Number(product.discount) || 0;
  const candidate = discount > 0 ? Number(product.price) || 0 : Number(product.comparePrice) || 0;
  if (!(candidate > price)) return { price, was: null, percentOff: 0 };
  return { price, was: candidate, percentOff: Math.round((1 - price / candidate) * 100) };
}
