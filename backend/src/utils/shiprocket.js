/**
 * The Shiprocket API client (https://apidocs.shiprocket.in). Every call to Shiprocket goes
 * through here; nothing else in the app talks to it.
 *
 * Configuration comes from the environment only (Render), never from Settings or the database:
 *   SHIPROCKET_EMAIL, SHIPROCKET_PASSWORD  an API user (Shiprocket: Settings → API → Configure →
 *                                          API Users), not the owner's own login
 *   SHIPROCKET_PICKUP_LOCATION             the pickup location's nickname in Shiprocket
 *   SHIPROCKET_PICKUP_PINCODE              that pickup location's 6-digit PIN code (courier
 *                                          serviceability is asked from it)
 *   SHIPROCKET_WEBHOOK_TOKEN               the token Shiprocket sends with tracking webhooks
 *   SHIPROCKET_CHANNEL_ID                  optional: the Shiprocket channel to file orders under
 * Without the first four the shop works exactly as before Shiprocket: no shipment buttons, no
 * PIN check, the delivery window from Settings (isShiprocketConfigured()).
 *
 * Token: POST /auth/login returns a bearer token that lives about ten days (Shiprocket's
 * Authentication guide). It is kept in memory only, renewed after 8 days, and renewed once when a
 * call answers 401. A refused login (wrong email or password) is not retried for 5 minutes:
 * Shiprocket locks an API user for half an hour after repeated failed logins.
 *
 * Retries: only for calls Shiprocket documents as safe to repeat (GETs; creating an order with
 * the same order_id returns the existing order; requesting a pickup twice is refused with
 * "Already in Pickup Queue"; cancelling an order twice is acknowledged), on a network error,
 * a timeout or a 5xx. Assigning an AWB, which charges the wallet, is never retried here: the
 * caller reads the shipment back first (utils/shipments.js).
 *
 * Logging: only the operation, the outcome and the HTTP status. Never the credentials, the token,
 * a request or response body (they hold the customer's name, phone and address) or Shiprocket's
 * error text (it can quote the values it refused).
 *
 * Tests and the e2e stack replace fetch with setShiprocketFetch(); the real API is never reached
 * from a test.
 */
const logger = require('./logger');

const BASE_URL = 'https://apiv2.shiprocket.in/v1/external';
const DEFAULT_TIMEOUT_MS = 12_000;
const DAY = 24 * 60 * 60 * 1000;
/** Shiprocket tokens last "typically about 10 days"; renew well before. */
const TOKEN_MAX_AGE_MS = 8 * DAY;
const LOGIN_REFUSED_PAUSE_MS = 5 * 60 * 1000;
const RETRY_DELAYS_MS = [300, 900];
/** The shortest webhook token accepted: it is the only thing that proves a webhook is Shiprocket's. */
const MIN_WEBHOOK_TOKEN_LENGTH = 24;

class ShiprocketError extends Error {
  /**
   * @param {string} message what the admin is told
   * @param {{ status?: number, code?: string, upstreamStatus?: number }} [details]
   *   status is the HTTP status the shop answers with; code says what kind of failure it was
   */
  constructor(message, { status = 502, code = 'server', upstreamStatus } = {}) {
    super(message);
    this.name = 'ShiprocketError';
    this.status = status;
    this.code = code;
    this.upstreamStatus = upstreamStatus;
  }
}

const NOT_CONFIGURED = 'Shiprocket is not set up on the server.';

/** The Shiprocket settings from the environment, trimmed. */
const getShiprocketConfig = (env = process.env) => ({
  email: (env.SHIPROCKET_EMAIL || '').trim(),
  password: env.SHIPROCKET_PASSWORD || '',
  pickupLocation: (env.SHIPROCKET_PICKUP_LOCATION || '').trim(),
  pickupPincode: (env.SHIPROCKET_PICKUP_PINCODE || '').trim(),
  webhookToken: env.SHIPROCKET_WEBHOOK_TOKEN || '',
  channelId: /^\d+$/.test((env.SHIPROCKET_CHANNEL_ID || '').trim()) ? Number(env.SHIPROCKET_CHANNEL_ID.trim()) : undefined,
});

/** True when the API user, the pickup location and its PIN code are all set. */
const isShiprocketConfigured = (env = process.env) => {
  const config = getShiprocketConfig(env);
  return Boolean(config.email && config.password && config.pickupLocation && /^[1-9]\d{5}$/.test(config.pickupPincode));
};

/** True when tracking webhooks can be accepted: a long enough token is set. */
const isWebhookConfigured = (env = process.env) => getShiprocketConfig(env).webhookToken.length >= MIN_WEBHOOK_TOKEN_LENGTH;

let fetchOverride = null;
/** Replaces fetch for every Shiprocket call (tests and the e2e stack); null restores it. */
const setShiprocketFetch = (fn) => {
  fetchOverride = fn;
};

let tokenState = { token: null, obtainedAt: 0 };
let loginInFlight = null;
let loginRefusedUntil = 0;

/** Forgets the token and the login pause (tests only). */
const resetShiprocketForTests = () => {
  tokenState = { token: null, obtainedAt: 0 };
  loginInFlight = null;
  loginRefusedUntil = 0;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Shiprocket's own reason for refusing a request, shortened, for the admin. */
const upstreamMessage = (data) => {
  let text = '';
  if (data && typeof data === 'object') {
    if (typeof data.message === 'string') text = data.message;
    if (data.errors && typeof data.errors === 'object') {
      const first = Object.values(data.errors).flat().find((value) => typeof value === 'string');
      if (first) text = text ? `${text}: ${first}` : first;
    }
  }
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 240);
};

/** One HTTP request to Shiprocket. Network failures become a ShiprocketError. */
const send = async (method, path, { query, body, token, timeoutMs = DEFAULT_TIMEOUT_MS }) => {
  const fetchImpl = fetchOverride || globalThis.fetch;
  const search = query
    ? `?${new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]))}`
    : '';
  let response;
  try {
    response = await fetchImpl(`${BASE_URL}${path}${search}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    throw new ShiprocketError(timedOut ? 'Shiprocket took too long to answer. Please try again.' : 'Shiprocket could not be reached. Please try again.', {
      status: timedOut ? 504 : 502,
      code: timedOut ? 'timeout' : 'unreachable',
    });
  }
  let data = null;
  try {
    const text = await response.text();
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { status: response.status, data };
};

const logFailure = (operation, error) => {
  logger.warn(`Shiprocket ${operation} failed: ${error.code}${error.upstreamStatus ? ` (HTTP ${error.upstreamStatus})` : ''}`);
};

/** Signs the API user in (one sign-in at a time) and keeps the token. */
const login = async () => {
  if (Date.now() < loginRefusedUntil) {
    throw new ShiprocketError(
      'Shiprocket refused the API user a few minutes ago. Check SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD on the server, then try again in 5 minutes.',
      { status: 502, code: 'auth' }
    );
  }
  if (loginInFlight) return loginInFlight;
  const { email, password } = getShiprocketConfig();
  loginInFlight = (async () => {
    const res = await send('POST', '/auth/login', { body: { email, password } });
    if (res.status === 200 && res.data && typeof res.data.token === 'string' && res.data.token) {
      tokenState = { token: res.data.token, obtainedAt: Date.now() };
      return tokenState.token;
    }
    if (res.status >= 400 && res.status < 500) {
      loginRefusedUntil = Date.now() + LOGIN_REFUSED_PAUSE_MS;
      const error = new ShiprocketError(
        'Shiprocket refused the API user. Check SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD on the server: they must be an API user from Shiprocket Settings → API, not your own login.',
        { status: 502, code: 'auth', upstreamStatus: res.status }
      );
      logFailure('sign-in', error);
      throw error;
    }
    const error = new ShiprocketError('Shiprocket is not answering properly right now. Please try again.', {
      status: 502,
      code: 'server',
      upstreamStatus: res.status,
    });
    logFailure('sign-in', error);
    throw error;
  })();
  try {
    return await loginInFlight;
  } finally {
    loginInFlight = null;
  }
};

const currentToken = async () => {
  if (tokenState.token && Date.now() - tokenState.obtainedAt < TOKEN_MAX_AGE_MS) return tokenState.token;
  return login();
};

/**
 * An authenticated call. `retry` only for calls Shiprocket documents as safe to repeat.
 * @returns {Promise<{ status: number, data: any }>} any 2xx answer
 */
const call = async (operation, method, path, { query, body, retry = false, timeoutMs } = {}) => {
  if (!isShiprocketConfigured()) throw new ShiprocketError(NOT_CONFIGURED, { status: 409, code: 'not_configured' });
  const attempts = retry ? RETRY_DELAYS_MS.length + 1 : 1;
  let renewed = false;
  for (let attempt = 1; ; attempt++) {
    const token = await currentToken();
    let res;
    try {
      res = await send(method, path, { query, body, token, timeoutMs });
    } catch (error) {
      if (attempt < attempts) {
        await sleep(RETRY_DELAYS_MS[attempt - 1]);
        continue;
      }
      logFailure(operation, error);
      throw error;
    }
    if (res.status === 401 && !renewed) {
      // An expired or revoked token: sign in again once and repeat the same request
      renewed = true;
      tokenState = { token: null, obtainedAt: 0 };
      attempt -= 1;
      continue;
    }
    if (res.status >= 500 && attempt < attempts) {
      await sleep(RETRY_DELAYS_MS[attempt - 1]);
      continue;
    }
    if (res.status >= 200 && res.status < 300) return res;

    let error;
    if (res.status === 401) {
      error = new ShiprocketError('Shiprocket did not accept the API user. Check SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD on the server.', {
        status: 502,
        code: 'auth',
        upstreamStatus: 401,
      });
    } else if (res.status === 403) {
      error = new ShiprocketError(
        'The Shiprocket API user is not allowed to do this. In Shiprocket (Settings → API → API Users), give it the Orders, Courier and Shipments modules.',
        { status: 502, code: 'forbidden', upstreamStatus: 403 }
      );
    } else if (res.status === 429) {
      error = new ShiprocketError('Shiprocket is busy (too many requests). Please try again in a minute.', {
        status: 503,
        code: 'rate_limited',
        upstreamStatus: 429,
      });
    } else if (res.status >= 500) {
      error = new ShiprocketError('Shiprocket is not answering properly right now. Please try again.', {
        status: 502,
        code: 'server',
        upstreamStatus: res.status,
      });
    } else {
      const reason = upstreamMessage(res.data);
      error = new ShiprocketError(reason ? `Shiprocket refused this: ${reason}` : 'Shiprocket refused this request.', {
        status: 422,
        code: 'rejected',
        upstreamStatus: res.status,
      });
    }
    logFailure(operation, error);
    throw error;
  }
};

/** A refusal carried inside a 200 answer (Shiprocket does this for several operations). */
const refusedInBody = (operation, message) => {
  const error = new ShiprocketError(message, { status: 422, code: 'rejected', upstreamStatus: 200 });
  logFailure(operation, error);
  return error;
};

// ---------- Operations ----------

/**
 * Creates the order on Shiprocket (POST /orders/create/adhoc). Safe to repeat with the same
 * order_id: Shiprocket then returns the order it already has.
 * @returns {Promise<{ orderId: number, shipmentId: number, awb: string|null, courierId: number|null, courierName: string|null }>}
 */
const createAdhocOrder = async (payload) => {
  const { data } = await call('create order', 'POST', '/orders/create/adhoc', { body: payload, retry: true });
  if (!data || !data.order_id || !data.shipment_id) {
    throw refusedInBody('create order', `Shiprocket did not create the shipment${upstreamMessage(data) ? `: ${upstreamMessage(data)}` : '.'}`);
  }
  return {
    orderId: Number(data.order_id),
    shipmentId: Number(data.shipment_id),
    awb: data.awb_code ? String(data.awb_code) : null,
    courierId: data.courier_company_id ? Number(data.courier_company_id) : null,
    courierName: data.courier_name ? String(data.courier_name) : null,
  };
};

/**
 * The couriers that deliver a shipment (GET /courier/serviceability/), by the Shiprocket order id
 * or by PIN codes, weight and payment.
 * @returns {Promise<{ couriers: object[], recommendedId: number|null }>} no couriers when nothing serves it
 */
const checkServiceability = async (params, { timeoutMs } = {}) => {
  const { data } = await call('serviceability', 'GET', '/courier/serviceability/', { query: params, retry: true, timeoutMs });
  const status = Number(data?.status);
  const list = data?.data?.available_courier_companies;
  if (!Array.isArray(list) || list.length === 0) {
    // "No Courier Serviceable" arrives as status 404 in the body; anything else unexpected is a fault
    if (status === 404 || Array.isArray(list)) return { couriers: [], recommendedId: null };
    throw refusedInBody('serviceability', `Shiprocket could not check couriers${upstreamMessage(data) ? `: ${upstreamMessage(data)}` : '.'}`);
  }
  const recommended = Number(data.data.recommended_courier_company_id || data.data.shiprocket_recommended_courier_id) || null;
  return { couriers: list.filter((c) => c && typeof c === 'object'), recommendedId: recommended };
};

/**
 * Books the courier and the AWB (POST /courier/assign/awb). Charges the wallet; never retried.
 * @returns {Promise<{ awb: string, courierId: number|null, courierName: string|null, pickupScheduledAt: string|null }>}
 */
const assignAwb = async ({ shipmentId, courierId }) => {
  const body = { shipment_id: shipmentId, is_return: 0 };
  if (courierId) body.courier_id = courierId;
  const { data } = await call('assign AWB', 'POST', '/courier/assign/awb', { body });
  const assigned = data?.response?.data;
  if (Number(data?.awb_assign_status) === 1 && assigned?.awb_code) {
    return {
      awb: String(assigned.awb_code),
      courierId: assigned.courier_company_id ? Number(assigned.courier_company_id) : null,
      courierName: assigned.courier_name ? String(assigned.courier_name) : null,
      pickupScheduledAt: assigned.pickup_scheduled_date || null,
    };
  }
  if (Number(data?.status_code) === 350) {
    const error = refusedInBody('assign AWB', 'Your Shiprocket wallet balance is too low to book this courier. Recharge the wallet in Shiprocket, then press Resume.');
    error.code = 'wallet';
    throw error;
  }
  const reason = (assigned && typeof assigned.awb_assign_error === 'string' && assigned.awb_assign_error) || upstreamMessage(data);
  throw refusedInBody('assign AWB', `Shiprocket could not book the courier${reason ? `: ${reason.slice(0, 240)}` : '.'}`);
};

/** One shipment's record (GET /shipments/{id}): its AWB, courier, label and manifest. */
const getShipment = async (shipmentId) => {
  const { data } = await call('read shipment', 'GET', `/shipments/${encodeURIComponent(shipmentId)}`, { retry: true });
  return data?.data && typeof data.data === 'object' ? data.data : {};
};

/**
 * Asks the courier to collect the shipment (POST /courier/generate/pickup). A shipment already
 * in the pickup queue counts as done.
 * @returns {Promise<{ pickupScheduledAt: string|null, alreadyQueued: boolean }>}
 */
const requestPickup = async (shipmentId) => {
  try {
    const { data } = await call('request pickup', 'POST', '/courier/generate/pickup', { body: { shipment_id: [shipmentId] }, retry: true });
    if (data && data.pickup_status !== undefined && Number(data.pickup_status) !== 1) {
      throw refusedInBody('request pickup', `Shiprocket could not book the pickup${upstreamMessage(data) ? `: ${upstreamMessage(data)}` : '.'}`);
    }
    return { pickupScheduledAt: data?.response?.pickup_scheduled_date || null, alreadyQueued: false };
  } catch (error) {
    if (error instanceof ShiprocketError && error.code === 'rejected' && /already in pickup queue/i.test(error.message)) {
      return { pickupScheduledAt: null, alreadyQueued: true };
    }
    throw error;
  }
};

/** The shipping label PDF (POST /courier/generate/label). */
const generateLabel = async (shipmentId) => {
  const { data } = await call('generate label', 'POST', '/courier/generate/label', { body: { shipment_id: [shipmentId] } });
  if (Number(data?.label_created) === 1 && typeof data.label_url === 'string' && data.label_url) return data.label_url;
  const reason = typeof data?.response === 'string' ? data.response : upstreamMessage(data);
  throw refusedInBody('generate label', `Shiprocket could not make the label${reason ? `: ${reason.slice(0, 240)}` : '.'}`);
};

/**
 * The manifest PDF: generated (POST /manifests/generate), or printed again when Shiprocket says
 * it already exists (POST /manifests/print).
 */
const generateManifest = async (shipmentId, srOrderId) => {
  try {
    const { data } = await call('generate manifest', 'POST', '/manifests/generate', { body: { shipment_id: [shipmentId] } });
    if (typeof data?.manifest_url === 'string' && data.manifest_url) return data.manifest_url;
  } catch (error) {
    if (!(error instanceof ShiprocketError && error.code === 'rejected' && /already generated/i.test(error.message))) throw error;
  }
  const { data } = await call('print manifest', 'POST', '/manifests/print', { body: { order_ids: [String(srOrderId)] } });
  if (typeof data?.manifest_url === 'string' && data.manifest_url) return data.manifest_url;
  throw refusedInBody('print manifest', `Shiprocket has not made the manifest yet${upstreamMessage(data) ? `: ${upstreamMessage(data)}` : '. Try again in a few minutes.'}`);
};

/** The tracking record of an AWB (GET /courier/track/awb/{awb}); null when there are no scans yet. */
const trackAwb = async (awb) => {
  const { data } = await call('track', 'GET', `/courier/track/awb/${encodeURIComponent(awb)}`, { retry: true });
  const tracking = data?.tracking_data;
  if (!tracking || typeof tracking !== 'object') return null;
  return tracking;
};

/**
 * Cancels the Shiprocket order and, when it has an AWB that is not yet picked up, its shipment
 * (POST /orders/cancel). Repeating it is acknowledged, so it is retried.
 */
const cancelOrder = async (srOrderId) => {
  const { data } = await call('cancel order', 'POST', '/orders/cancel', { body: { ids: [Number(srOrderId)] }, retry: true });
  return { message: typeof data?.message === 'string' ? data.message.slice(0, 240) : '' };
};

module.exports = {
  BASE_URL,
  TOKEN_MAX_AGE_MS,
  MIN_WEBHOOK_TOKEN_LENGTH,
  ShiprocketError,
  getShiprocketConfig,
  isShiprocketConfigured,
  isWebhookConfigured,
  setShiprocketFetch,
  resetShiprocketForTests,
  createAdhocOrder,
  checkServiceability,
  assignAwb,
  getShipment,
  requestPickup,
  generateLabel,
  generateManifest,
  trackAwb,
  cancelOrder,
};
