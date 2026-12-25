// Run with: npm test (node --test; Node 22.18+ strips the TypeScript types of the imported file)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseGuestLink, guestLinkPath, guestLinkUrl } from '../src/lib/guest-order.ts';

const ID = '64b7f0f0f0f0f0f0f0f0f0f0';
const TOKEN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJ_-01234';

describe('guest order links', () => {
  it('reads the order id and token from the part after #', () => {
    assert.deepEqual(parseGuestLink(`#${ID}.${TOKEN}`), { orderId: ID, token: TOKEN });
    assert.deepEqual(parseGuestLink(`${ID}.${TOKEN}`), { orderId: ID, token: TOKEN });
  });

  it('refuses anything that is not an order id and a 43-character token', () => {
    for (const hash of ['', '#', `#${ID}`, `#${ID}.`, `#${ID}.short`, `#not-an-id.${TOKEN}`, `#${ID}.${TOKEN}x`, `#${ID}.${TOKEN.slice(1)}!`]) {
      assert.equal(parseGuestLink(hash), null, hash);
    }
  });

  it('keeps the token after # in the link, never in the path or query', () => {
    assert.equal(guestLinkPath({ orderId: ID, token: TOKEN }), `/order-status#${ID}.${TOKEN}`);
    const url = new URL(guestLinkUrl({ orderId: ID, token: TOKEN }, 'https://vasukriti.store'));
    assert.equal(url.pathname, '/order-status');
    assert.equal(url.search, '');
    assert.equal(url.hash, `#${ID}.${TOKEN}`);
  });
});
