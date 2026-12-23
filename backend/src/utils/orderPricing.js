const Settings = require('../models/Settings');
const { roundMoney } = require('./money');

/**
 * The checkout rules used when no Settings document exists: the values that were hard-coded
 * before checkout read Settings (free shipping from 5000, else 200; no tax; COD without limits).
 */
const FALLBACK_RULES = Object.freeze({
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

const numberOr = (value, fallback) => (Number.isFinite(value) ? value : fallback);

/**
 * Reads shipping, tax and COD rules from the admin Settings, falling back per field.
 * Settings.getSettings() is not used because it creates a document as a side effect.
 */
const loadPricingRules = async () => {
  const settings = await Settings.findOne().lean();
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
};

/**
 * Prices an order. Shipping is free when shipping charges are off or the subtotal reaches the
 * threshold.
 *
 * Listed prices INCLUDE GST (the owner's decision): the customer pays the listed price and tax is
 * never added on top. When tax is enabled, `tax` is the GST already inside the discounted amount,
 * amount - amount / (1 + rate), kept for invoices and shown as "Includes ₹X GST". The Settings
 * flag tax.includedInPrice is therefore not used: prices are always tax-inclusive.
 * @returns {{ shippingCharge: number, tax: number, totalAmount: number }}
 */
const priceOrder = ({ subtotal, discount = 0 }, rules) => {
  const discounted = roundMoney(Math.max(0, subtotal - discount));
  const shippingCharge =
    !rules.shippingEnabled || subtotal >= rules.freeShippingThreshold ? 0 : roundMoney(rules.shippingCharge);
  const tax =
    rules.taxEnabled && rules.taxRate > 0
      ? roundMoney(discounted - discounted / (1 + rules.taxRate / 100))
      : 0;
  return { shippingCharge, tax, totalAmount: roundMoney(discounted + shippingCharge) };
};

/**
 * Why cash on delivery cannot be used for this total, or null when it can.
 */
const codRefusal = (totalAmount, rules) => {
  if (!rules.codEnabled) return 'Cash on delivery is not available';
  if (totalAmount < rules.codMinOrderAmount) {
    return `Cash on delivery needs an order of at least ₹${rules.codMinOrderAmount}`;
  }
  if (totalAmount > rules.codMaxOrderAmount) {
    return `Cash on delivery is available for orders up to ₹${rules.codMaxOrderAmount}`;
  }
  return null;
};

module.exports = { FALLBACK_RULES, loadPricingRules, priceOrder, codRefusal };
