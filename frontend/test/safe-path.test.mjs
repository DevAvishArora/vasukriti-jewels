// Run with: npm test (node --test; Node 22.18+ strips the TypeScript types of the imported file)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { safePath } from '../src/lib/safe-path.ts';

const ORIGIN = 'https://shop.example';

describe('safePath keeps ?redirect on this site', () => {
  for (const value of [
    '/%09/evil.example',
    '/%0A/evil.example',
    '/%0D/evil.example',
    '/%09\\evil.example',
    '/.//evil.example',
    '//evil.example',
    '/\\evil.example',
    'https://evil.example/',
    'evil.example',
    '/%E0%A4%A',
    '',
    null,
  ]) {
    it(`refuses ${JSON.stringify(value)}`, () => {
      assert.equal(safePath(value, ORIGIN), null);
    });
  }

  it('accepts a plain path', () => {
    assert.equal(safePath('/checkout', ORIGIN), '/checkout');
  });

  it('keeps the query and hash', () => {
    assert.equal(safePath('/account/orders?x=1#y', ORIGIN), '/account/orders?x=1#y');
  });

  it('returns the normalised path, not the raw value', () => {
    assert.equal(safePath('/shop/../cart', ORIGIN), '/cart');
  });
});
