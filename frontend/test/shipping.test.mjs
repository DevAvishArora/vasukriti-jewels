// Run with: npm test (node --test; Node 22.18+ strips the TypeScript types of the imported file)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { estimateRange, deliveryCheckBody, PINCODE, BEFORE_PICKUP, STEP_LABEL } from '../src/lib/shipping.ts';

describe('delivery to a PIN code', () => {
  it('shows the estimate as dates in India time, one date when both ends match', () => {
    const from = new Date('2026-12-25T06:00:00Z');
    assert.equal(estimateRange({ minDays: 3, maxDays: 5 }, from), 'Mon, 28 Dec – Wed, 30 Dec');
    assert.equal(estimateRange({ minDays: 2, maxDays: 2 }, from), 'Sun, 27 Dec');
    assert.equal(estimateRange(null, from), null, 'no estimate: no promise');
  });

  it('accepts only Indian PIN codes', () => {
    for (const pin of ['110001', '302001', '799001']) assert.ok(PINCODE.test(pin), pin);
    for (const pin of ['012345', '11000', '1100011', 'abcdef', '']) assert.ok(!PINCODE.test(pin), pin);
  });

  it('sends at most 50 lines with quantities the API takes', () => {
    const items = Array.from({ length: 60 }, (_, i) => ({ product: `p${i}`, quantity: i === 0 ? 0 : i === 1 ? 500 : 2 }));
    const body = deliveryCheckBody('110001', items);
    assert.equal(body.items.length, 50);
    assert.equal(body.items[0].quantity, 1);
    assert.equal(body.items[1].quantity, 100);
    assert.deepEqual(deliveryCheckBody('110001'), { pincode: '110001', items: [] });
  });

  it('knows which shipments can still be cancelled and names every step', () => {
    assert.ok(BEFORE_PICKUP.has('booked'));
    assert.ok(!BEFORE_PICKUP.has('in_transit'));
    assert.deepEqual(Object.keys(STEP_LABEL), ['creating', 'created', 'awb_assigned', 'pickup_requested', 'label_ready', 'done']);
  });
});
