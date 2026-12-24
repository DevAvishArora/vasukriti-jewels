// Run with: npm test (node --test; Node 22.18+ strips the TypeScript types of the imported file)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, csvRow } from '../src/lib/csv.ts';

describe('CSV cells cannot run as spreadsheet formulas', () => {
  it('turns text that a spreadsheet would read as a formula into plain text', () => {
    assert.equal(csvCell('=HYPERLINK("https://evil.example","Open")'), `"'=HYPERLINK(""https://evil.example"",""Open"")"`);
    assert.equal(csvCell('+1'), "'+1");
    assert.equal(csvCell('-2'), "'-2");
    assert.equal(csvCell('@SUM(A1:A9)'), "'@SUM(A1:A9)");
    assert.equal(csvCell('  =1+1'), "'  =1+1");
    assert.equal(csvCell('\t=1+1'), "'\t=1+1");
    assert.equal(csvCell('\r=1+1'), `"'\r=1+1"`);
  });

  it('leaves ordinary text alone, quoting only commas, quotes and line breaks', () => {
    assert.equal(csvCell('Enamel Segmented Bangle Pastel Garden'), 'Enamel Segmented Bangle Pastel Garden');
    assert.equal(csvCell('Ring, adjustable'), '"Ring, adjustable"');
    assert.equal(csvCell('The "Ocean Sage" bangle'), '"The ""Ocean Sage"" bangle"');
    assert.equal(csvCell('BG-PG'), 'BG-PG');
  });

  it('writes numbers as numbers, negative ones included', () => {
    assert.equal(csvCell(-5), '-5');
    assert.equal(csvCell(1200), '1200');
    assert.equal(csvCell(0), '0');
    assert.equal(csvCell(null), '');
    assert.equal(csvCell(undefined), '');
  });

  it('joins a row', () => {
    assert.equal(csvRow(['=cmd', 'Ring, gold', -3]), `'=cmd,"Ring, gold",-3`);
  });
});
