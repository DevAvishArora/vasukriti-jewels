// Run with: npm test (node --test; Node 22.18+ strips the TypeScript types of the imported file)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, csvRow } from '../src/lib/csv.ts';

/**
 * A small RFC 4180 style reader: `sep` between fields, a field opened by a quote runs to the
 * closing quote ("" is a quote), anything after it up to the separator is kept (as Excel does).
 * Line breaks end a row.
 */
function parse(text, sep) {
  const rows = [[]];
  let field = '';
  let i = 0;
  let quoted = false;
  let atStart = true;
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i += 2; continue; }
      if (ch === '"') { quoted = false; i += 1; continue; }
      field += ch; i += 1; continue;
    }
    if (ch === '"' && atStart) { quoted = true; atStart = false; i += 1; continue; }
    if (ch === sep) { rows.at(-1).push(field); field = ''; atStart = true; i += 1; continue; }
    if (ch === '\n' || ch === '\r') { rows.at(-1).push(field); field = ''; atStart = true; rows.push([]); i += 1; continue; }
    field += ch; atStart = false; i += 1;
  }
  rows.at(-1).push(field);
  return rows;
}

const startsLikeFormula = (cell) => /^[=+\-@]/.test(cell.replace(/^[\s"]+/, ''));

const ATTACKS = ['A;"=1+1;B', 'A\n=1+1', 'Ring;=1+1', 'a\t@SUM(1)', '"=HYPERLINK(x)', '=HYPERLINK("https://evil.example")', '+1', '-2', '@SUM(A1)', '  =1+1', '\r=1+1'];

describe('CSV cells cannot run as spreadsheet formulas', () => {
  for (const attack of ATTACKS) {
    for (const position of ['first', 'later']) {
      it(`${JSON.stringify(attack)} in the ${position} column stays text for comma and semicolon readers`, () => {
        const row = position === 'first' ? [attack, 'Plain', 3] : ['Plain', 'Second', attack, 3];
        const line = csvRow(row);
        for (const sep of [',', ';']) {
          const rows = parse(line, sep);
          assert.equal(rows.length, 1, `one row for ${sep}`);
          for (const cell of rows[0]) assert.equal(startsLikeFormula(cell), false, `${sep} reader cell ${JSON.stringify(cell)} from ${line}`);
        }
      });
    }
  }

  it('leaves a plain name as it is (quoted)', () => {
    assert.equal(csvCell('Enamel Segmented Bangle Pastel Garden'), '"Enamel Segmented Bangle Pastel Garden"');
    assert.deepEqual(parse(csvRow(['Black-Pearl', 'BG-PG']), ','), [['Black-Pearl', 'BG-PG']]);
  });

  it('round-trips commas and quotes in a value', () => {
    const name = 'Ring, adjustable "Ocean Sage"';
    assert.deepEqual(parse(csvRow([name, 'x']), ','), [[name, 'x']]);
  });

  it('writes numbers as unquoted numbers, negative ones included', () => {
    assert.equal(csvCell(-5), '-5');
    assert.equal(csvCell(1200), '1200');
    assert.equal(csvCell(null), '');
    assert.deepEqual(parse(csvRow(['Ring', -5]), ','), [['Ring', '-5']]);
  });
});
