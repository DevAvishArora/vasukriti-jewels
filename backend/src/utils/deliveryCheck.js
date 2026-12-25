/**
 * "Do you deliver to my PIN code, is cash on delivery possible there, and when would it arrive?"
 * for shoppers (POST /api/shipping/serviceability), and the same check when an order is placed.
 *
 * With Shiprocket set up, the answer comes from its courier serviceability (from the pickup PIN
 * code to the shopper's, for the parcel's weight): delivered when any courier serves the PIN;
 * cash on delivery when any of those couriers takes COD (each courier's `cod` flag); the dates
 * are the fastest courier's estimate to the default courier's (the one an admin is offered first:
 * Shiprocket's recommendation, else the cheapest), plus the days the shop needs to pack
 * (Settings shipping.dispatchDays). Answers are cached for 6 hours per PIN code and 0.5 kg weight
 * step, so a busy product page asks Shiprocket once per PIN; a failure is remembered for a
 * minute so a Shiprocket outage is not hammered.
 *
 * Without Shiprocket, or when it cannot be reached, the answer is the delivery window from
 * Settings (shipping.estimatedDeliveryDays), exactly what the shop showed before Shiprocket,
 * with `serviceable: null` (not known). The order check then lets the order through (fails
 * open): a shop that cannot reach Shiprocket for a minute should still take orders, and the
 * admin sees the PIN code when booking the courier.
 *
 * Neither the PIN code nor the parcel is logged.
 */
const Settings = require('../models/Settings');
const logger = require('./logger');
const { TtlCache } = require('./locationLookup');
const { packageFor } = require('./shippingPackage');
const { isShiprocketConfigured, getShiprocketConfig, checkServiceability, ShiprocketError } = require('./shiprocket');

const HOUR = 60 * 60 * 1000;
const ANSWER_TTL_MS = 6 * HOUR;
const FAILURE_TTL_MS = 60 * 1000;
/** A shopper waits on this; the order check too. */
const SERVICEABILITY_TIMEOUT_MS = 5000;
const PINCODE = /^[1-9]\d{5}$/;

const answers = new TtlCache(5000, ANSWER_TTL_MS);
const inFlight = new Map();

/** Empties the cache (tests only). */
const resetDeliveryCheckForTests = () => {
  answers.clear();
  inFlight.clear();
};

const wholeDays = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 60 ? Math.round(value) : null);

/** The delivery window and packing days from Settings. */
const loadDeliverySettings = async () => {
  const settings = await Settings.findOne().select('shipping').lean();
  const days = settings?.shipping?.estimatedDeliveryDays || {};
  const min = wholeDays(days.min);
  const max = wholeDays(days.max);
  let window = null;
  if (min !== null || max !== null) {
    const low = min ?? max ?? 0;
    window = { minDays: low, maxDays: Math.max(low, max ?? low) };
  }
  return { window, dispatchDays: wholeDays(settings?.shipping?.dispatchDays) ?? 1 };
};

const rateOf = (courier) => {
  const rate = Number(courier?.rate);
  return Number.isFinite(rate) ? rate : null;
};

/**
 * The courier an admin is offered first, and that automatic shipments use: Shiprocket's
 * recommendation when it is in the list, else the cheapest with a rate, else the first.
 */
const pickDefaultCourier = (couriers, recommendedId) => {
  if (!Array.isArray(couriers) || couriers.length === 0) return null;
  const recommended = recommendedId && couriers.find((c) => Number(c.courier_company_id) === Number(recommendedId));
  if (recommended) return recommended;
  const priced = couriers.filter((c) => rateOf(c) !== null).sort((a, b) => rateOf(a) - rateOf(b));
  return priced[0] || couriers[0];
};

const etaDays = (courier) => {
  const days = Number.parseInt(courier?.estimated_delivery_days, 10);
  return Number.isFinite(days) && days > 0 && days <= 60 ? days : null;
};

/** What the couriers say for one PIN code and weight step (cached). */
const courierAnswer = async (pincode, weightKg) => {
  const key = `${pincode}|${weightKg}`;
  const cached = answers.get(key);
  if (cached) {
    if (cached.error) throw cached.error;
    return cached;
  }
  if (inFlight.has(key)) return inFlight.get(key);
  const pending = (async () => {
    try {
      const { couriers, recommendedId } = await checkServiceability(
        { pickup_postcode: getShiprocketConfig().pickupPincode, delivery_postcode: pincode, weight: weightKg, cod: 0 },
        { timeoutMs: SERVICEABILITY_TIMEOUT_MS }
      );
      const days = couriers.map(etaDays).filter((d) => d !== null);
      const fastest = days.length ? Math.min(...days) : null;
      const chosen = etaDays(pickDefaultCourier(couriers, recommendedId));
      const answer = {
        serviceable: couriers.length > 0,
        codAvailable: couriers.some((c) => Number(c.cod) === 1),
        minDays: fastest,
        maxDays: fastest === null ? null : Math.max(fastest, chosen ?? fastest),
      };
      answers.set(key, answer);
      return answer;
    } catch (error) {
      answers.set(key, { error }, FAILURE_TTL_MS);
      throw error;
    }
  })();
  inFlight.set(key, pending);
  try {
    return await pending;
  } finally {
    inFlight.delete(key);
  }
};

/** Shiprocket's weight in 0.5 kg steps, so nearby weights share a cached answer. */
const weightStep = (kg) => Math.max(0.5, Math.ceil(kg / 0.5) * 0.5);

/**
 * Whether the shop delivers to `pincode`, whether COD is possible there, and the estimated days.
 * @param {{ pincode: string, lines?: Array<{ product: string, quantity: number }> }} input
 * @returns {Promise<{ configured: boolean, source: 'shiprocket'|'settings', fallback: boolean,
 *   pincode: string, serviceable: boolean|null, cod: { available: boolean|null, reason: string|null },
 *   estimate: { minDays: number, maxDays: number }|null, message: string|null }>}
 */
const checkDelivery = async ({ pincode, lines = [] }) => {
  const { window, dispatchDays } = await loadDeliverySettings();
  const fromSettings = (configured, fallback, message = null) => ({
    configured,
    source: 'settings',
    fallback,
    pincode,
    serviceable: null,
    cod: { available: null, reason: null },
    estimate: window,
    message,
  });
  if (!isShiprocketConfigured()) return fromSettings(false, false);
  if (!PINCODE.test(pincode)) {
    return { ...fromSettings(true, false), serviceable: false, estimate: null, message: 'Please enter a valid 6-digit PIN code.' };
  }

  const parcel = await packageFor(lines.length ? lines : [{ product: null, quantity: 1 }]);
  let answer;
  try {
    answer = await courierAnswer(pincode, weightStep(parcel.weightKg));
  } catch (error) {
    if (!(error instanceof ShiprocketError)) throw error;
    return fromSettings(true, true, 'We could not check delivery to this PIN code just now.');
  }
  if (!answer.serviceable) {
    return {
      configured: true,
      source: 'shiprocket',
      fallback: false,
      pincode,
      serviceable: false,
      cod: { available: false, reason: 'We do not deliver to this PIN code yet.' },
      estimate: null,
      message: 'Sorry, we do not deliver to this PIN code yet.',
    };
  }
  return {
    configured: true,
    source: 'shiprocket',
    fallback: false,
    pincode,
    serviceable: true,
    cod: answer.codAvailable
      ? { available: true, reason: null }
      : { available: false, reason: 'Cash on delivery is not available for this PIN code. Please pay online.' },
    estimate: answer.minDays === null ? window : { minDays: answer.minDays + dispatchDays, maxDays: answer.maxDays + dispatchDays },
    message: null,
  };
};

/**
 * Why an order to this PIN code cannot be placed, or null. Checked when an order is placed
 * (signed-in and guest), only with Shiprocket set up; when Shiprocket cannot be reached the order
 * goes through (and a warning is logged).
 * @param {{ pincode: string, lines: Array<{ product: string, quantity: number }>, paymentMethod: string }} input
 */
const deliveryRefusal = async ({ pincode, lines, paymentMethod }) => {
  if (!isShiprocketConfigured()) return null;
  const result = await checkDelivery({ pincode: String(pincode || ''), lines });
  if (result.fallback) {
    logger.warn('Order accepted without a delivery check: Shiprocket could not be reached (the Settings delivery window applies)');
    return null;
  }
  if (result.serviceable === false) {
    return `We do not deliver to PIN code ${pincode} yet. Please use another delivery address.`;
  }
  if (paymentMethod === 'cod' && result.cod.available === false) {
    return `Cash on delivery is not available for PIN code ${pincode}. Please choose to pay online.`;
  }
  return null;
};

module.exports = {
  ANSWER_TTL_MS,
  checkDelivery,
  deliveryRefusal,
  pickDefaultCourier,
  loadDeliverySettings,
  resetDeliveryCheckForTests,
};
