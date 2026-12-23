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
