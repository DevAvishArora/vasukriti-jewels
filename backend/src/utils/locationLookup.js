/**
 * Address help for the checkout and address forms, from two free public services, called only
 * from here (the browser never calls them: no CORS or CSP exceptions, one place to cache and
 * throttle):
 *
 *   - India Post's PIN code directory (api.postalpincode.in): a 6-digit PIN gives its district,
 *     state and post offices. Answers are cached for a week (PINs rarely change).
 *   - OpenStreetMap Nominatim reverse geocoding: a point gives a street address. Its usage policy
 *     (https://operations.osmfoundation.org/policies/nominatim/) asks for an identifying
 *     User-Agent, at most one request a second and cached results: requests here are spaced at
 *     least 1.1 s apart across the whole server, a queue longer than a few seconds is refused
 *     with "busy" instead of waiting, and answers are cached for a day per ~11 m square.
 *
 * Every call has a timeout. When a service is down or slow the caller gets a LookupError with a
 * status (502, 503, 504) and the forms fall back to typing the address by hand. Coordinates are
 * customer location data: the route takes them in a POST body (never the URL, which request and
 * error logs record), they are rounded to about 11 m before they are cached or sent on, and
 * neither they nor the address found are ever logged.
 *
 * LOCATION_LOOKUP=off turns both services off (the e2e stack and the backend tests use it, so a
 * test never reaches the internet); tests install a fake fetch with setFetchForTests().
 */

const PINCODE_URL = 'https://api.postalpincode.in/pincode/';
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/reverse';
const USER_AGENT = 'VasukritiJewelsShop/1.0 (+https://vasukriti.store)';
const TIMEOUT_MS = 4000;
const NOMINATIM_GAP_MS = 1100;
/** A reverse lookup that would wait longer than this for its turn is refused as busy. */
const NOMINATIM_MAX_WAIT_MS = 4000;
const DAY = 24 * 60 * 60 * 1000;

const PINCODE = /^[1-9]\d{5}$/;

class LookupError extends Error {
  /**
   * @param {number} status the HTTP status to answer with
   * @param {string} message what the shopper is told
   */
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** A small cache with a time to live and a size cap (the oldest entry goes first). */
class TtlCache {
  constructor(max, ttlMs) {
    this.max = max;
    this.ttlMs = ttlMs;
    this.map = new Map();
  }

  get(key) {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (hit.expires <= Date.now()) {
      this.map.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key, value, ttlMs = this.ttlMs) {
    this.map.delete(key);
    this.map.set(key, { value, expires: Date.now() + ttlMs });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
  }

  clear() {
    this.map.clear();
  }
}

const pincodeCache = new TtlCache(5000, 7 * DAY);
const reverseCache = new TtlCache(5000, DAY);
/** Lookups of the same PIN while one is on its way share its answer. */
const pincodeInFlight = new Map();

let fetchForTests = null;
/** Replaces fetch for both services (tests only); null restores the default. */
function setFetchForTests(fn) {
  fetchForTests = fn;
}

function fetcher() {
  if (fetchForTests) return fetchForTests;
  if (process.env.LOCATION_LOOKUP === 'off') return null;
  return globalThis.fetch;
}

async function getJson(url, headers) {
  const fetchImpl = fetcher();
  if (!fetchImpl) throw new LookupError(503, 'Address lookup is not available right now. Please type your address.');
  let response;
  try {
    response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    throw new LookupError(
      timedOut ? 504 : 502,
      timedOut ? 'Address lookup took too long. Please type your address.' : 'Address lookup is not available right now. Please type your address.'
    );
  }
  if (response.status === 429) throw new LookupError(503, 'Address lookup is busy. Please try again in a moment, or type your address.');
  if (!response.ok) throw new LookupError(502, 'Address lookup is not available right now. Please type your address.');
  try {
    return await response.json();
  } catch {
    throw new LookupError(502, 'Address lookup is not available right now. Please type your address.');
  }
}

const clean = (value) => (typeof value === 'string' ? value.trim() : '');

/** The most frequent value in a list (the PIN's district when its post offices disagree). */
function mostCommon(values) {
  const counts = new Map();
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best = '';
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

/**
 * The PIN's city (district), state and post offices.
 * @param {string} pin six digits
 * @returns {Promise<{ pincode: string, city: string, district: string, state: string, localities: string[] }>}
 */
async function lookupPincode(pin) {
  if (!PINCODE.test(pin)) throw new LookupError(400, 'Please provide a valid 6-digit pincode');
  const cached = pincodeCache.get(pin);
  if (cached) {
    if (cached.notFound) throw new LookupError(404, 'We could not find this PIN code. Please check it, or type your city and state.');
    return cached;
  }
  if (pincodeInFlight.has(pin)) return pincodeInFlight.get(pin);

  const pending = (async () => {
    const body = await getJson(`${PINCODE_URL}${pin}`, { Accept: 'application/json', 'User-Agent': USER_AGENT });
    const entry = Array.isArray(body) ? body[0] : null;
    if (!entry || typeof entry !== 'object') throw new LookupError(502, 'Address lookup is not available right now. Please type your address.');
    const offices = Array.isArray(entry.PostOffice) ? entry.PostOffice.filter((o) => o && typeof o === 'object') : [];
    if (entry.Status !== 'Success' || offices.length === 0) {
      // Remembered for a day, so a mistyped PIN does not reach India Post on every keystroke
      pincodeCache.set(pin, { notFound: true }, DAY);
      throw new LookupError(404, 'We could not find this PIN code. Please check it, or type your city and state.');
    }
    const district = mostCommon(offices.map((o) => clean(o.District)));
    const state = mostCommon(offices.map((o) => clean(o.State)));
    const localities = [...new Set(offices.map((o) => clean(o.Name)).filter(Boolean))].sort((a, b) => a.localeCompare(b)).slice(0, 40);
    const result = { pincode: pin, city: district, district, state, localities };
    pincodeCache.set(pin, result);
    return result;
  })();

  pincodeInFlight.set(pin, pending);
  try {
    return await pending;
  } finally {
    pincodeInFlight.delete(pin);
  }
}

/** When the next Nominatim request may go out (performance-independent wall clock, ms). */
let nominatimNextSlot = 0;

/** Waits for this request's turn at Nominatim, or refuses when the queue is too long. */
async function nominatimTurn() {
  const now = Date.now();
  const at = Math.max(now, nominatimNextSlot);
  if (at - now > NOMINATIM_MAX_WAIT_MS) {
    throw new LookupError(503, 'Address lookup is busy. Please try again in a moment, or type your address.');
  }
  nominatimNextSlot = at + NOMINATIM_GAP_MS;
  if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));
}

/**
 * The street address at a point.
 * @param {number} lat
 * @param {number} lon
 * @returns {Promise<{ addressLine1: string, addressLine2: string, city: string, state: string, pincode: string, country: string, inIndia: boolean }>}
 */
async function reverseGeocode(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new LookupError(400, 'That location could not be read');
  }
  // Rounded to 4 decimals (about 11 m, enough for a street) before anything else: the cache key
  // and the request to Nominatim carry no more precision than that
  const roundedLat = lat.toFixed(4);
  const roundedLon = lon.toFixed(4);
  const key = `${roundedLat},${roundedLon}`;
  const cached = reverseCache.get(key);
  if (cached) return cached;

  await nominatimTurn();
  const url = `${NOMINATIM_URL}?format=jsonv2&addressdetails=1&zoom=18&accept-language=en&lat=${roundedLat}&lon=${roundedLon}`;
  const body = await getJson(url, { Accept: 'application/json', 'User-Agent': USER_AGENT, Referer: 'https://vasukriti.store/' });
  const address = body && typeof body === 'object' && body.address && typeof body.address === 'object' ? body.address : null;
  if (!address) throw new LookupError(404, 'We could not find an address here. Please type your address.');

  const a = (field) => clean(address[field]);
  const unique = (parts) => [...new Set(parts.filter(Boolean))];
  const line1 = unique([[a('house_number'), a('road')].filter(Boolean).join(' '), a('building') || a('amenity')]).join(', ');
  const line2 = unique([a('neighbourhood'), a('suburb') || a('quarter') || a('residential')]).join(', ');
  const city = a('city') || a('town') || a('village') || a('city_district') || a('county') || a('state_district');
  const postcode = a('postcode').replace(/\s+/g, '');
  const country = a('country_code').toLowerCase();
  const result = {
    addressLine1: line1 || line2,
    addressLine2: line1 ? line2 : '',
    city,
    state: a('state'),
    pincode: PINCODE.test(postcode) ? postcode : '',
    country,
    inIndia: country === 'in',
  };
  reverseCache.set(key, result);
  return result;
}

/** Empties both caches and the Nominatim queue (tests only). */
function resetForTests() {
  pincodeCache.clear();
  reverseCache.clear();
  pincodeInFlight.clear();
  nominatimNextSlot = 0;
}

module.exports = {
  lookupPincode,
  reverseGeocode,
  LookupError,
  TtlCache,
  setFetchForTests,
  resetForTests,
  USER_AGENT,
  NOMINATIM_GAP_MS,
};
