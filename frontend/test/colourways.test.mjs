// Run with: npm test (node --test; Node 22.18+ strips the TypeScript types of the imported file)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { colourwaysOf } from '../src/lib/product.ts';

const p = (id, name) => ({ _id: id, name });

describe('colourwaysOf', () => {
  const bangles = [
    p('1', 'Enamel Segmented Bangle Pastel Garden'),
    p('2', 'Enamel Segmented Bangle Ocean Sage'),
    p('3', 'Enamel Segmented Bangle Black Pearl'),
    p('4', 'Charm Link Bracelet'),
  ];

  it('finds the other colours of a design named "<design> <colour>", the piece first', () => {
    const result = colourwaysOf(bangles[0], bangles);
    assert.deepEqual(result.map((c) => c.product._id), ['1', '2', '3']);
    assert.deepEqual(result.map((c) => c.label), ['Pastel Garden', 'Ocean Sage', 'Black Pearl']);
  });

  it('finds the other colours of a design named "<design>, <colour>"', () => {
    const list = [p('a', 'Enamel Bangle, Black Pearl'), p('b', 'Enamel Bangle, Caramel Ivory'), p('c', 'Swirl Stud Earrings')];
    const result = colourwaysOf(list[1], list);
    assert.deepEqual(result.map((c) => [c.product._id, c.label]), [['b', 'Caramel Ivory'], ['a', 'Black Pearl']]);
  });

  it('returns nothing for a piece with no other colours', () => {
    assert.deepEqual(colourwaysOf(bangles[3], bangles), []);
  });

  it('does not pair names that share only a short or generic start', () => {
    const list = [p('x', 'Silver Hoop Earring'), p('y', 'Silver Hoop'), p('z', 'Daisy Flower Earring'), p('w', 'Statement Cocktail Ring'), p('v', 'Statement Studs')];
    assert.deepEqual(colourwaysOf(list[0], list), []);
    assert.deepEqual(colourwaysOf(list[3], list), []);
  });
});
