// Run with: npm test (node --test; Node 22.18+ strips the TypeScript types of the imported file)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { finalPriceOf, reconcileCart } from '../src/lib/pricing.ts';

describe('finalPriceOf', () => {
  it('is the price when there is no discount', () => {
    assert.equal(finalPriceOf({ price: 1200, discount: 0 }), 1200);
    assert.equal(finalPriceOf({ price: 1200 }), 1200);
  });

  it('takes the discount off, rounded to paise as the server does', () => {
    assert.equal(finalPriceOf({ price: 1200, discount: 10 }), 1080);
    assert.equal(finalPriceOf({ price: 999, discount: 15 }), 849.15);
    assert.equal(finalPriceOf({ price: 333, discount: 33 }), 223.11);
  });

  it('ignores a stale finalPrice field', () => {
    assert.equal(finalPriceOf({ price: 1000, discount: 20, finalPrice: 1000 }), 800);
  });
});

describe('reconcileCart', () => {
  const line = (id, name, price, quantity, stock = 5) => ({ product: { _id: id, name, price, discount: 0, stock }, quantity, price });
  const current = (id, name, price, stock, discount = 0) => ({ _id: id, name, price, stock, discount });

  it('changes nothing when the shop has not changed', () => {
    const lines = [line('a', 'Ring', 300, 2)];
    const { lines: next, changes } = reconcileCart(lines, [current('a', 'Ring', 300, 5)]);
    assert.deepEqual(changes, []);
    assert.equal(next[0].price, 300);
    assert.equal(next[0].quantity, 2);
  });

  it('takes the new price, and a discount added since', () => {
    const { lines: next, changes } = reconcileCart([line('a', 'Ring', 300, 1), line('b', 'Bangle', 1200, 1)], [
      current('a', 'Ring', 350, 5),
      current('b', 'Bangle', 1200, 5, 10),
    ]);
    assert.deepEqual(next.map((l) => l.price), [350, 1080]);
    assert.deepEqual(changes, [
      { kind: 'price', name: 'Ring', from: 300, to: 350 },
      { kind: 'price', name: 'Bangle', from: 1200, to: 1080 },
    ]);
  });

  it('caps the quantity at the stock left', () => {
    const { lines: next, changes } = reconcileCart([line('a', 'Ring', 300, 4)], [current('a', 'Ring', 300, 2)]);
    assert.equal(next[0].quantity, 2);
    assert.equal(next[0].product.stock, 2);
    assert.deepEqual(changes, [{ kind: 'stock', name: 'Ring', quantity: 2, stock: 2 }]);
  });

  it('keeps a sold-out piece, marked by stock 0, and says so once', () => {
    const first = reconcileCart([line('a', 'Ring', 300, 1)], [current('a', 'Ring', 300, 0)]);
    assert.equal(first.lines[0].product.stock, 0);
    assert.deepEqual(first.changes, [{ kind: 'sold-out', name: 'Ring' }]);
    const again = reconcileCart(first.lines, [current('a', 'Ring', 300, 0)]);
    assert.deepEqual(again.changes, []);
  });

  it('removes a piece no longer sold', () => {
    const { lines: next, changes } = reconcileCart([line('a', 'Ring', 300, 1), line('b', 'Bangle', 900, 1)], [current('b', 'Bangle', 900, 3)]);
    assert.deepEqual(next.map((l) => l.product._id), ['b']);
    assert.deepEqual(changes, [{ kind: 'gone', name: 'Ring' }]);
  });
});

import { priceDisplayOf } from '../src/lib/pricing.ts';

describe('priceDisplayOf', () => {
  it('shows only the price when nothing is higher (a compare-at price of 0 included)', () => {
    assert.deepEqual(priceDisplayOf({ price: 1100, discount: 0, comparePrice: 0 }), { price: 1100, was: null, percentOff: 0 });
    assert.deepEqual(priceDisplayOf({ price: 1100 }), { price: 1100, was: null, percentOff: 0 });
  });

  it('strikes through the price before a discount', () => {
    assert.deepEqual(priceDisplayOf({ price: 1200, discount: 10 }), { price: 1080, was: 1200, percentOff: 10 });
  });

  it('strikes through a higher compare-at price, with the real saving (never "0% OFF")', () => {
    assert.deepEqual(priceDisplayOf({ price: 1200, discount: 0, comparePrice: 1500 }), { price: 1200, was: 1500, percentOff: 20 });
  });

  it('ignores a compare-at price that is not higher', () => {
    assert.deepEqual(priceDisplayOf({ price: 1200, comparePrice: 1000 }), { price: 1200, was: null, percentOff: 0 });
  });
});
