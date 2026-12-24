// Run with: npm test (node --test; Node 22.18+ strips the TypeScript types of the imported file)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fitWithin, needsShrinking, outputTypeFor, MAX_EDGE, KEEP_AS_IS_BYTES, MAX_UPLOAD_BYTES } from '../src/lib/image-prepare.ts';

describe('photos are shrunk before upload', () => {
  it('scales the long edge down to 2000 px and keeps the shape', () => {
    assert.deepEqual(fitWithin(4000, 3000), { width: 2000, height: 1500 });
    assert.deepEqual(fitWithin(3024, 4032), { width: 1500, height: 2000 });
    assert.deepEqual(fitWithin(6000, 10), { width: 2000, height: 3 });
  });

  it('never enlarges, and copes with nonsense sizes', () => {
    assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
    assert.deepEqual(fitWithin(MAX_EDGE, MAX_EDGE), { width: MAX_EDGE, height: MAX_EDGE });
    assert.deepEqual(fitWithin(0, 100), { width: 0, height: 0 });
    assert.deepEqual(fitWithin(Number.NaN, 100), { width: 0, height: 0 });
  });

  it('keeps a small photo as it is, and shrinks a large or heavy one', () => {
    assert.equal(needsShrinking({ size: 400_000, type: 'image/jpeg' }, 1200, 1200), false);
    assert.equal(needsShrinking({ size: KEEP_AS_IS_BYTES + 1, type: 'image/jpeg' }, 1200, 1200), true);
    assert.equal(needsShrinking({ size: 400_000, type: 'image/png' }, 2400, 1200), true);
  });

  it('keeps an animated GIF unless it is over the limit', () => {
    assert.equal(needsShrinking({ size: 3_000_000, type: 'image/gif' }, 3000, 3000), false);
    assert.equal(needsShrinking({ size: MAX_UPLOAD_BYTES + 1, type: 'image/gif' }, 300, 300), true);
  });

  it('saves JPEG as JPEG and everything else as WebP (transparency is kept)', () => {
    assert.equal(outputTypeFor('image/jpeg'), 'image/jpeg');
    for (const type of ['image/png', 'image/webp', 'image/avif', 'image/gif']) assert.equal(outputTypeFor(type), 'image/webp');
  });
});
