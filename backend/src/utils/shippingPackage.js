/**
 * The parcel an order makes, as Shiprocket needs it: weight in kg and size in cm.
 *
 * Weight: each piece's own weight (Product.weight, grams) times its quantity, or the shop-wide
 * default (Settings shipping.package.defaultWeightGrams) for a piece without one, plus the
 * packaging (packagingWeightGrams).
 * Size: the default box from Settings, grown on each side to fit the largest piece that has its
 * own size (Product.dimensions length × width × height). Jewellery is small, so one box of the
 * default size holds a normal order; a larger piece makes the box larger.
 *
 * Couriers charge on the larger of the real and the volumetric weight; these numbers are what
 * Shiprocket prices and books with, so the owner can correct them per piece in the product form.
 */
const mongoose = require('mongoose');
const Product = require('../models/Product');
const Settings = require('../models/Settings');

const DEFAULT_PACKAGE = Object.freeze({
  defaultWeightGrams: 100,
  packagingWeightGrams: 50,
  lengthCm: 15,
  breadthCm: 12,
  heightCm: 6,
});

const positive = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback);
const nonNegative = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback);

/** The package defaults from Settings, per field falling back to DEFAULT_PACKAGE. */
const loadPackageDefaults = async () => {
  const settings = await Settings.findOne().select('shipping').lean();
  const stored = settings?.shipping?.package || {};
  return {
    defaultWeightGrams: positive(stored.defaultWeightGrams, DEFAULT_PACKAGE.defaultWeightGrams),
    packagingWeightGrams: nonNegative(stored.packagingWeightGrams, DEFAULT_PACKAGE.packagingWeightGrams),
    lengthCm: positive(stored.lengthCm, DEFAULT_PACKAGE.lengthCm),
    breadthCm: positive(stored.breadthCm, DEFAULT_PACKAGE.breadthCm),
    heightCm: positive(stored.heightCm, DEFAULT_PACKAGE.heightCm),
  };
};

const round = (value, places) => Math.round(value * 10 ** places) / 10 ** places;

/**
 * The parcel for these lines.
 * @param {Array<{ product: string|object, quantity: number }>} lines product ids and quantities
 * @param {object} [defaults] from loadPackageDefaults(); read when not given
 * @returns {Promise<{ weightKg: number, weightGrams: number, lengthCm: number, breadthCm: number, heightCm: number }>}
 */
const packageFor = async (lines, defaults) => {
  const rules = defaults || (await loadPackageDefaults());
  const ids = lines.map((line) => String(line.product?._id ?? line.product)).filter((id) => mongoose.isValidObjectId(id));
  const products = await Product.find({ _id: { $in: ids } }).select('weight dimensions').lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));

  let grams = rules.packagingWeightGrams;
  let length = rules.lengthCm;
  let breadth = rules.breadthCm;
  let height = rules.heightCm;
  for (const line of lines) {
    const product = byId.get(String(line.product?._id ?? line.product));
    const quantity = Math.max(1, Number(line.quantity) || 1);
    grams += positive(product?.weight, rules.defaultWeightGrams) * quantity;
    const size = product?.dimensions || {};
    length = Math.max(length, positive(size.length, 0));
    breadth = Math.max(breadth, positive(size.width, 0));
    height = Math.max(height, positive(size.height, 0));
  }
  return {
    weightGrams: Math.round(grams),
    // Shiprocket wants more than 0 kg; 3 decimals is a gram
    weightKg: Math.max(0.01, round(grams / 1000, 3)),
    lengthCm: Math.max(0.5, round(length, 1)),
    breadthCm: Math.max(0.5, round(breadth, 1)),
    heightCm: Math.max(0.5, round(height, 1)),
  };
};

module.exports = { DEFAULT_PACKAGE, loadPackageDefaults, packageFor };
