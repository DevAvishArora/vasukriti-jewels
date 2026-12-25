/**
 * The address help behind the forms: GET /api/location/pincode/:pin (India Post) and
 * POST /api/location/reverse (OpenStreetMap Nominatim). No request leaves the process: a fake
 * fetch stands in for both services and records what was asked.
 */
const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, stopTestApp, api } = require('./helpers/setup');
const location = require('../src/utils/locationLookup');

let app;
/** Every request the fake fetch received: { url, headers } */
let requests;

before(async () => {
  app = await startTestApp();
});
after(stopTestApp);
beforeEach(() => {
  requests = [];
  location.resetForTests();
});
afterEach(() => location.setFetchForTests(null));

const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

/** A fake fetch that answers each request with `respond(url)`. */
const fakeFetch = (respond) =>
  location.setFetchForTests(async (url, options = {}) => {
    requests.push({ url: String(url), headers: options.headers ?? {} });
    return respond(String(url), options);
  });

const INDIA_POST_302001 = [
  {
    Message: 'Number of pincode(s) found:3',
    Status: 'Success',
    PostOffice: [
      { Name: 'Jaipur G.P.O.', District: 'Jaipur', State: 'Rajasthan', Country: 'India', Pincode: '302001' },
      { Name: 'Johari Bazar', District: 'Jaipur', State: 'Rajasthan', Country: 'India', Pincode: '302001' },
      { Name: 'Tripolia Bazar', District: 'Jaipur', State: 'Rajasthan', Country: 'India', Pincode: '302001' },
    ],
  },
];

describe('PIN code lookup', () => {
  it('answers the district, state and post offices, and serves the second ask from its cache', async () => {
    fakeFetch(() => json(INDIA_POST_302001));
    const res = await api(app).get('/api/location/pincode/302001');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, {
      pincode: '302001',
      city: 'Jaipur',
      district: 'Jaipur',
      state: 'Rajasthan',
      localities: ['Jaipur G.P.O.', 'Johari Bazar', 'Tripolia Bazar'],
    });
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, 'https://api.postalpincode.in/pincode/302001');
    assert.match(requests[0].headers['User-Agent'], /VasukritiJewels/);

    const again = await api(app).get('/api/location/pincode/302001');
    assert.equal(again.status, 200);
    assert.equal(requests.length, 1, 'cached');
  });

  it('shares one upstream request between lookups of the same PIN at the same time', async () => {
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    fakeFetch(async () => {
      await gate;
      return json(INDIA_POST_302001);
    });
    const pending = Promise.all([location.lookupPincode('302001'), location.lookupPincode('302001')]);
    release();
    const [a, b] = await pending;
    assert.equal(a.city, 'Jaipur');
    assert.equal(b.state, 'Rajasthan');
    assert.equal(requests.length, 1);
  });

  it('refuses a malformed PIN with 400 without asking India Post', async () => {
    fakeFetch(() => json(INDIA_POST_302001));
    for (const pin of ['012345', '30200', '3020011', 'abcdef', '30 001']) {
      const res = await api(app).get(`/api/location/pincode/${encodeURIComponent(pin)}`);
      assert.equal(res.status, 400, pin);
    }
    assert.equal(requests.length, 0);
  });

  it('says 404 for a PIN India Post does not know, and remembers it', async () => {
    fakeFetch(() => json([{ Message: 'No records found', Status: 'Error', PostOffice: null }]));
    const res = await api(app).get('/api/location/pincode/999999');
    assert.equal(res.status, 404);
    assert.match(res.body.message, /could not find this PIN/);
    assert.equal((await api(app).get('/api/location/pincode/999999')).status, 404);
    assert.equal(requests.length, 1);
  });

  it('answers 502, 503 or 504 (never 500) when India Post fails, is busy, is slow or answers nonsense', async () => {
    const cases = [
      [() => json({}, 500), 502],
      [() => json({}, 429), 503],
      [() => json('<html>', 200), 502],
      [() => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad json'); } }), 502],
      [() => { throw Object.assign(new Error('timed out'), { name: 'TimeoutError' }); }, 504],
      [() => { throw new TypeError('fetch failed'); }, 502],
    ];
    for (const [respond, status] of cases) {
      location.resetForTests();
      fakeFetch(respond);
      const res = await api(app).get('/api/location/pincode/302001');
      assert.equal(res.status, status, String(respond));
      assert.equal(res.body.success, false);
      assert.match(res.body.message, /type your address|try again/i);
    }
  });

  it('answers 503 when lookups are turned off (LOCATION_LOOKUP=off, as in tests and e2e)', async () => {
    const res = await api(app).get('/api/location/pincode/302001');
    assert.equal(res.status, 503);
  });

  it('limits each client to 30 lookups a minute', async () => {
    fakeFetch(() => json(INDIA_POST_302001));
    const ip = '10.250.1.1';
    let last;
    for (let i = 0; i < 31; i += 1) last = await api(app, undefined, ip).get('/api/location/pincode/302001');
    assert.equal(last.status, 429);
    assert.match(last.body.message, /Too many address lookups/);
  });
});

const NOMINATIM_JAIPUR = {
  display_name: '14, Lotus Street, Bani Park, Jaipur, Rajasthan, 302016, India',
  address: {
    house_number: '14',
    road: 'Lotus Street',
    neighbourhood: 'Bani Park',
    suburb: 'Civil Lines',
    city: 'Jaipur',
    state: 'Rajasthan',
    postcode: '302016',
    country: 'India',
    country_code: 'in',
  },
};

/** Asks for the address at a point, the way the forms do: a POST with the point in the body. */
const reverse = (body) => api(app).post('/api/location/reverse').send(body);

describe('reverse geocoding', () => {
  it('turns a point into address fields, identifying the shop to Nominatim', async () => {
    fakeFetch(() => json(NOMINATIM_JAIPUR));
    const res = await reverse({ lat: 26.926, lon: 75.798 });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.data, {
      addressLine1: '14 Lotus Street',
      addressLine2: 'Bani Park, Civil Lines',
      city: 'Jaipur',
      state: 'Rajasthan',
      pincode: '302016',
      country: 'in',
      inIndia: true,
    });
    const asked = new URL(requests[0].url);
    assert.equal(asked.origin + asked.pathname, 'https://nominatim.openstreetmap.org/reverse');
    assert.equal(asked.searchParams.get('format'), 'jsonv2');
    // Rounded to 4 decimals (about 11 m) before it leaves the server
    assert.equal(asked.searchParams.get('lat'), '26.9260');
    assert.equal(asked.searchParams.get('lon'), '75.7980');
    assert.match(requests[0].headers['User-Agent'], /VasukritiJewels/);
  });

  it('serves the same spot (within about 11 m) from its cache', async () => {
    fakeFetch(() => json(NOMINATIM_JAIPUR));
    await reverse({ lat: 26.92601, lon: 75.79801 });
    await reverse({ lat: 26.92604, lon: 75.79803 });
    assert.equal(requests.length, 1);
  });

  it('leaves out a postcode that is not an Indian PIN, and says when the point is abroad', async () => {
    fakeFetch(() => json({ address: { road: 'Baker Street', city: 'London', state: 'England', postcode: 'NW1 6XE', country_code: 'gb' } }));
    const res = await reverse({ lat: 51.5237, lon: -0.1585 });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.pincode, '');
    assert.equal(res.body.data.inIndia, false);
    assert.equal(res.body.data.addressLine1, 'Baker Street');
  });

  it('puts the area on the first line when there is no street', async () => {
    fakeFetch(() => json({ address: { neighbourhood: 'Bani Park', town: 'Jaipur', state: 'Rajasthan', postcode: '302016', country_code: 'in' } }));
    const res = await reverse({ lat: 26.9, lon: 75.8 });
    assert.equal(res.body.data.addressLine1, 'Bani Park');
    assert.equal(res.body.data.addressLine2, '');
    assert.equal(res.body.data.city, 'Jaipur');
  });

  it('refuses missing or impossible coordinates with 400 without asking Nominatim', async () => {
    fakeFetch(() => json(NOMINATIM_JAIPUR));
    for (const body of [{}, { lat: 26.9 }, { lat: 'abc', lon: 75 }, { lat: 91, lon: 75 }, { lat: 26, lon: 181 }, { lat: [26], lon: { $gt: 1 } }, { lat: '26.9; drop', lon: '75' }]) {
      const res = await reverse(body);
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    assert.equal(requests.length, 0);
  });

  it('says 404 when Nominatim has no address there, and 502 when it fails', async () => {
    fakeFetch(() => json({ error: 'Unable to geocode' }));
    assert.equal((await reverse({ lat: 0, lon: 0 })).status, 404);
    location.resetForTests();
    fakeFetch(() => json({}, 503));
    assert.equal((await reverse({ lat: 1, lon: 1 })).status, 502);
  });

  it('spaces requests to Nominatim at least a second apart', async () => {
    const times = [];
    fakeFetch(() => {
      times.push(Date.now());
      return json(NOMINATIM_JAIPUR);
    });
    await Promise.all([location.reverseGeocode(10, 10), location.reverseGeocode(11, 11)]);
    assert.equal(times.length, 2);
    assert.ok(times[1] - times[0] >= location.NOMINATIM_GAP_MS - 20, `gap ${times[1] - times[0]} ms`);
  });

  it('refuses as busy, without queueing, when the wait for a turn would be too long', async () => {
    fakeFetch(() => json(NOMINATIM_JAIPUR));
    const settled = await Promise.allSettled([1, 2, 3, 4, 5, 6].map((n) => location.reverseGeocode(n, n)));
    const busy = settled.filter((s) => s.status === 'rejected');
    assert.ok(busy.length >= 1, 'some refused');
    for (const s of busy) assert.equal(s.reason.status, 503);
    assert.ok(requests.length <= 5);
  });
});

describe('privacy of a shopper location', () => {
  /**
   * Everything the app logs during `task`, from every level: the request logger (morgan writes
   * through the same logger), the error handler and the route itself.
   */
  const captureLogs = async (task) => {
    const Transport = require('winston-transport');
    const logger = require('../src/utils/logger');
    const lines = [];
    const capture = new (class extends Transport {
      log(info, done) {
        lines.push(JSON.stringify(info));
        done();
      }
    })({ level: 'silly' });
    const level = logger.level;
    logger.level = 'silly';
    logger.add(capture);
    try {
      await task();
    } finally {
      logger.remove(capture);
      logger.level = level;
    }
    return lines;
  };

  it('never puts the coordinates or the address found in a log, whether the lookup works, fails or is refused', async () => {
    const lines = await captureLogs(async () => {
      fakeFetch(() => json(NOMINATIM_JAIPUR));
      assert.equal((await reverse({ lat: 26.926037, lon: 75.798123 })).status, 200);
      location.resetForTests();
      fakeFetch(() => {
        throw new Error('connect ECONNREFUSED nominatim lat=26.926037');
      });
      assert.equal((await reverse({ lat: 26.926037, lon: 75.798123 })).status, 502);
      assert.equal((await reverse({ lat: 91, lon: 75.798123 })).status, 400);
    });
    assert.ok(lines.some((line) => line.includes('/api/location/reverse')), 'the request logger was captured');
    for (const line of lines) {
      assert.ok(!/26\.92|75\.79/.test(line), `a coordinate was logged: ${line}`);
      assert.ok(!/Lotus Street|Bani Park|302016/.test(line), `the address was logged: ${line}`);
    }
  });

  it('has no GET form: the point is never sent in a URL', async () => {
    fakeFetch(() => json(NOMINATIM_JAIPUR));
    assert.equal((await api(app).get('/api/location/reverse?lat=26.9&lon=75.8')).status, 404);
    assert.equal(requests.length, 0);
  });

  it('logs only the kind of an unexpected failure', async () => {
    const lines = await captureLogs(async () => {
      fakeFetch(() => ({
        ok: true,
        status: 200,
        // A body whose reading blows up with a message that carries the point
        json: async () => ({ get address() { throw new RangeError('bad address at 26.926037,75.798123 Lotus Street'); } }),
      }));
      assert.equal((await reverse({ lat: 26.926037, lon: 75.798123 })).status, 502);
    });
    assert.ok(lines.some((line) => line.includes('Address lookup failed unexpectedly') && line.includes('RangeError')));
    for (const line of lines) assert.ok(!/26\.92|75\.79|Lotus Street/.test(line), `logged: ${line}`);
  });
});
