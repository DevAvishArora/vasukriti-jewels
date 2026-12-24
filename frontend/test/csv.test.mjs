// Run with: npm test (node --test; Node 22.18+ strips the TypeScript types of the imported file)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, csvRow } from '../src/lib/csv.ts';

describe('CSV cells cannot run as spreadsheet formulas', () => {
  it('turns text that starts like a formula into plain text', () => {
    assert.equal(csvCell('=HYPERLINK("https://evil.example","Open")'), `"'=HYPERLINK(""https://evil.example"",""Open"")"`);
    assert.equal(csvCell('+1'), `"'+1"`);
    assert.equal(csvCell('-2'), `"'-2"`);
    assert.equal(csvCell('@SUM(A1:A9)'), `"'@SUM(A1:A9)"`);
    assert.equal(csvCell('  =1+1'), `"'  =1+1"`);
    assert.equal(csvCell('\t=1+1'), `"'\t'=1+1"`);
    assert.equal(csvCell('\r=1+1'), `"'\r=1+1"`);
  });

  it('neutralises a formula after a separator inside the text (semicolon-locale Excel splits there)', () => {
    assert.equal(csvCell('Ring;=1+1'), `"Ring;'=1+1"`);
    assert.equal(csvCell('a\t@SUM(1)'), `"a\t'@SUM(1)"`);
    assert.equal(csvCell('Ring, =1+1'), `"Ring, '=1+1"`);
    assert.equal(csvCell('Ring; -2'), `"Ring; '-2"`);
  });

  it('does so in the first column and in later ones', () => {
    assert.equal(csvRow(['Ring;=1+1', 'a\t@SUM(1)']), `"Ring;'=1+1","a\t'@SUM(1)"`);
    assert.equal(csvRow(['Plain', 'Ring;=1+1', 'a\t@SUM(1)', 4]), `"Plain","Ring;'=1+1","a\t'@SUM(1)",4`);
  });

  it('quotes every text cell and leaves ordinary text otherwise as it is', () => {
    assert.equal(csvCell('Enamel Segmented Bangle Pastel Garden'), '"Enamel Segmented Bangle Pastel Garden"');
    assert.equal(csvCell('Ring, adjustable "Ocean Sage"'), '"Ring, adjustable ""Ocean Sage"""');
    assert.equal(csvCell('BG-PG'), '"BG-PG"');
    assert.equal(csvCell('Black-Pearl'), '"Black-Pearl"');
  });

  it('writes numbers as unquoted numbers, negative ones included', () => {
    assert.equal(csvCell(-5), '-5');
    assert.equal(csvCell(1200), '1200');
    assert.equal(csvCell(0), '0');
    assert.equal(csvCell(null), '');
    assert.equal(csvCell(undefined), '');
    assert.equal(csvRow(['=cmd', 'Ring, gold', -3]), `"'=cmd","Ring, gold",-3`);
  });
});
