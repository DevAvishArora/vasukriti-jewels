/**
 * A fake Shiprocket API, answering the calls utils/shiprocket.js makes, for the backend tests and
 * the e2e stack (e2e/stack/backend.js). Install it with setShiprocketFetch(fake.fetch); the real
 * Shiprocket is never reached.
 *
 * It follows the documented behaviour the integration relies on (apidocs.shiprocket.in):
 *   - POST /auth/login gives a token; a wrong email or password answers 400; a token can be
 *     expired with expireTokens() (the next call answers 401).
 *   - Creating an order with an order_id it already has returns that order (no second one).
 *   - Serviceability answers couriers, or { status: 404, message: 'No Courier Serviceable' }.
 *   - Assigning an AWB twice is refused ("AWB is already assigned ..."); a low wallet answers
 *     200 with status_code 350.
 *   - A second pickup is refused with "Already in Pickup Queue."; a second manifest with
 *     "Manifest already generated." (then /manifests/print gives the link).
 *
 * PIN codes choose the courier answer: NOT_SERVICEABLE_PIN has no courier, NO_COD_PIN has
 * couriers without COD, WALLET_LOW_ONCE_PIN refuses the first AWB for a low wallet. Tests inject
 * other failures with fail(operation, outcome, times).
 */

const NOT_SERVICEABLE_PIN = '194101';
const NO_COD_PIN = '799001';
const WALLET_LOW_ONCE_PIN = '560100';

const COURIERS = [
  { courier_company_id: 10, courier_name: 'Delhivery Surface', rate: 72, estimated_delivery_days: '4', etd: 'Dec 29, 2026', rating: 4.6 },
  { courier_company_id: 20, courier_name: 'Xpressbees Surface', rate: 65, estimated_delivery_days: '5', etd: 'Dec 30, 2026', rating: 4.4 },
  { courier_company_id: 30, courier_name: 'Blue Dart Air', rate: 140, estimated_delivery_days: '2', etd: 'Dec 27, 2026', rating: 4.8 },
];

const json = (status, body) => ({
  status,
  ok: status >= 200 && status < 300,
  text: async () => (body === undefined ? '' : JSON.stringify(body)),
});

/**
 * @param {{ email?: string, password?: string, couriers?: object[], recommendedId?: number }} [options]
 */
const createFakeShiprocket = (options = {}) => {
  const credentials = { email: options.email ?? 'api-user@shop.test', password: options.password ?? 'fake-api-password' };
  const state = {
    tokens: new Set(),
    tokenCount: 0,
    orders: new Map(), // order_id (ours) -> record
    byShipment: new Map(), // shipment_id -> record
    tracking: new Map(), // awb -> tracking_data
    walletRefused: new Set(),
    nextId: 1000,
  };
  const calls = [];
  const failures = [];
  const hooks = [];

  const operationOf = (method, path) => {
    if (path === '/auth/login') return 'login';
    if (path === '/orders/create/adhoc') return 'create';
    if (path.startsWith('/courier/serviceability')) return 'serviceability';
    if (path === '/courier/assign/awb') return 'assign';
    if (path.startsWith('/shipments/')) return 'shipment';
    if (path === '/courier/generate/pickup') return 'pickup';
    if (path === '/courier/generate/label') return 'label';
    if (path === '/manifests/generate') return 'manifest';
    if (path === '/manifests/print') return 'print';
    if (path.startsWith('/courier/track/awb/')) return 'track';
    if (path === '/orders/cancel') return 'cancel';
    return 'unknown';
  };

  /**
   * Makes the next `times` calls to an operation fail.
   * @param {string} operation e.g. 'create', 'assign', 'serviceability'
   * @param {'network'|'timeout'|{ status: number, body?: object }|'booked-then-network'} outcome
   */
  const fail = (operation, outcome, times = 1) => {
    failures.push({ operation, outcome, times });
  };

  const takeFailure = (operation) => {
    const entry = failures.find((f) => f.operation === operation && f.times > 0);
    if (!entry) return null;
    entry.times -= 1;
    return entry.outcome;
  };

  const couriersFor = (pincode) => {
    if (pincode === NOT_SERVICEABLE_PIN) return [];
    const list = options.couriers || COURIERS;
    return list.map((c) => ({ ...c, cod: pincode === NO_COD_PIN ? 0 : (c.cod ?? 1) }));
  };

  const handlers = {
    login: ({ body }) => {
      if (body?.email !== credentials.email || body?.password !== credentials.password) {
        return json(400, { message: 'Invalid email and password combination', status_code: 400 });
      }
      state.tokenCount += 1;
      const token = `fake-sr-token-${state.tokenCount}`;
      state.tokens.add(token);
      return json(200, { id: 1, first_name: 'API', email: credentials.email, company_id: 1, token });
    },
    create: ({ body }) => {
      const existing = state.orders.get(body.order_id);
      if (existing) return json(200, { order_id: existing.srOrderId, shipment_id: existing.shipmentId, status: 'NEW', status_code: 1, awb_code: existing.awb || null });
      state.nextId += 1;
      const record = { srOrderId: state.nextId, shipmentId: state.nextId + 50000, payload: body, awb: null, courier: null, pickup: false, manifest: false, cancelled: false };
      state.orders.set(body.order_id, record);
      state.byShipment.set(record.shipmentId, record);
      return json(200, { order_id: record.srOrderId, shipment_id: record.shipmentId, status: 'NEW', status_code: 1, awb_code: null, courier_company_id: null, courier_name: null });
    },
    serviceability: ({ query }) => {
      let pincode = query.get('delivery_postcode');
      if (query.get('order_id')) {
        const record = [...state.orders.values()].find((r) => String(r.srOrderId) === query.get('order_id'));
        if (!record) return json(200, { status: 404, message: 'Order does not exist!' });
        pincode = record.payload.billing_pincode;
      }
      const couriers = couriersFor(pincode);
      if (couriers.length === 0) return json(200, { status: 404, message: 'No Courier Serviceable' });
      return json(200, {
        status: 200,
        currency: 'INR',
        data: { available_courier_companies: couriers, recommended_courier_company_id: options.recommendedId ?? 10 },
      });
    },
    assign: ({ body }) => {
      const record = state.byShipment.get(Number(body.shipment_id));
      if (!record) return json(400, { message: 'Invalid shipment id', status_code: 400 });
      if (record.awb) return json(400, { message: `AWB is already assigned with awb - ${record.awb} and status - 1`, status_code: 400 });
      if (record.payload.billing_pincode === WALLET_LOW_ONCE_PIN && !state.walletRefused.has(record.shipmentId)) {
        state.walletRefused.add(record.shipmentId);
        return json(200, { status_code: 350, message: 'Please recharge your wallet', awb_assign_status: 0 });
      }
      const courier = couriersFor(record.payload.billing_pincode).find((c) => c.courier_company_id === Number(body.courier_id)) || COURIERS[0];
      record.awb = `SRAWB${record.shipmentId}`;
      record.courier = courier;
      return json(200, {
        awb_assign_status: 1,
        response: { data: { awb_code: record.awb, courier_company_id: courier.courier_company_id, courier_name: courier.courier_name, shipment_id: record.shipmentId, order_id: record.srOrderId } },
      });
    },
    shipment: ({ path }) => {
      const record = state.byShipment.get(Number(path.split('/').pop()));
      if (!record) return json(200, {});
      return json(200, { data: { id: record.shipmentId, awb: record.awb, courier: record.courier?.courier_name ?? null, sr_courier_id: record.courier?.courier_company_id ?? null } });
    },
    pickup: ({ body }) => {
      const record = state.byShipment.get(Number(body.shipment_id?.[0]));
      if (!record) return json(400, { message: 'Invalid shipment id', status_code: 400 });
      if (!record.awb) return json(400, { message: 'Awb not Assigned' });
      if (record.pickup) return json(400, { message: 'Already in Pickup Queue.' });
      record.pickup = true;
      return json(200, { pickup_status: 1, response: { pickup_scheduled_date: '2026-12-26 12:00:00', pickup_token_number: 'REF-1', status: 3 } });
    },
    label: ({ body }) => {
      const record = state.byShipment.get(Number(body.shipment_id?.[0]));
      if (!record?.awb) return json(200, { label_created: 0, not_created: [], response: 'No valid shipment ids to print label' });
      return json(200, { label_created: 1, label_url: `https://fake-shiprocket.test/labels/${record.shipmentId}.pdf`, response: 'Label has been created and uploaded successfully!', not_created: [] });
    },
    manifest: ({ body }) => {
      const record = state.byShipment.get(Number(body.shipment_id?.[0]));
      if (!record?.pickup) return json(200, { status: 0, message: 'Manifest not generated', check_ids: [] });
      if (record.manifest) return json(400, { message: 'Manifest already generated.', status_code: 400 });
      record.manifest = true;
      return json(200, { status: 1, manifest_url: `https://fake-shiprocket.test/manifests/${record.shipmentId}.pdf` });
    },
    print: ({ body }) => {
      const record = [...state.orders.values()].find((r) => String(r.srOrderId) === String(body.order_ids?.[0]));
      if (!record?.pickup) return json(400, { message: 'Manifest cannot be printed!', status_code: 400 });
      return json(200, { manifest_url: `https://fake-shiprocket.test/manifests/${record.shipmentId}.pdf` });
    },
    track: ({ path }) => {
      const awb = decodeURIComponent(path.split('/').pop());
      const tracking = state.tracking.get(awb);
      if (!tracking) return json(200, { tracking_data: { track_status: 0, error: 'Aahh! There is no activities found in our DB. Please have some patience it will be updated soon.' } });
      return json(200, { tracking_data: tracking });
    },
    cancel: ({ body }) => {
      const record = [...state.orders.values()].find((r) => r.srOrderId === Number(body.ids?.[0]));
      if (!record) return json(400, { message: 'Order Id does not exist', status_code: 400 });
      if (record.cancelled) return json(200, { message: 'Order already in cancelled state', is_duplicate_request: 1, status_code: 200 });
      record.cancelled = true;
      return json(200, { message: 'Order cancelled successfully.', status_code: 200 });
    },
    unknown: () => json(404, { message: 'Not found' }),
  };

  const fetch = async (url, init = {}) => {
    const parsed = new URL(url);
    const path = parsed.pathname.replace(/^\/v1\/external/, '');
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    const auth = init.headers?.Authorization;
    const operation = operationOf(method, path);
    calls.push({ operation, method, path, query: Object.fromEntries(parsed.searchParams), body, auth });
    const hook = hooks.findIndex((h) => h.operation === operation);
    if (hook !== -1) await hooks.splice(hook, 1)[0].run();

    const failure = takeFailure(operation);
    if (failure === 'network') throw Object.assign(new Error('fetch failed'), { name: 'TypeError' });
    if (failure === 'timeout') throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    if (failure === 'booked-then-network') {
      handlers[operation]({ body, query: parsed.searchParams, path });
      throw Object.assign(new Error('fetch failed'), { name: 'TypeError' });
    }
    if (failure && typeof failure === 'object') return json(failure.status, failure.body);

    if (operation !== 'login') {
      const token = typeof auth === 'string' ? auth.replace(/^Bearer /, '') : '';
      if (!state.tokens.has(token)) return json(401, { message: 'Token has expired', status_code: 401 });
    }
    return handlers[operation]({ body, query: parsed.searchParams, path });
  };

  return {
    fetch,
    calls,
    state,
    credentials,
    fail,
    /** Runs `run` (awaited) when the next call to `operation` arrives, before it is answered. */
    before: (operation, run) => hooks.push({ operation, run }),
    /** Every token stops working (Shiprocket's expiry or a password change). */
    expireTokens: () => state.tokens.clear(),
    /** The tracking the fake answers for an AWB (a GET /courier/track/awb tracking_data). */
    setTracking: (awb, trackingData) => state.tracking.set(awb, trackingData),
    callsTo: (operation) => calls.filter((c) => c.operation === operation),
    reset: () => {
      calls.length = 0;
      failures.length = 0;
      hooks.length = 0;
    },
  };
};

module.exports = { createFakeShiprocket, COURIERS, NOT_SERVICEABLE_PIN, NO_COD_PIN, WALLET_LOW_ONCE_PIN };
