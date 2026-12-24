/**
 * One CSV cell for files the admin downloads and opens in Excel or Google Sheets.
 *
 * Spreadsheets run a cell that starts with =, +, -, or @ as a formula: a product name such as
 * `=HYPERLINK("https://…","Open")` would run when the file is opened. Text cells are therefore:
 *  1. stripped of every semicolon, tab, carriage return and line feed (each run becomes one
 *     space), so neither a semicolon-locale Excel nor a line break can start a new cell or row
 *     inside the value; these export fields (names, SKUs, categories, emails) carry no meaning in
 *     those characters;
 *  2. given a leading apostrophe when they start like a formula, after any spaces or quotes (the
 *     apostrophe shows as plain text);
 *  3. always quoted, with quotes inside doubled, so a comma stays inside its cell.
 * Real numbers (stock, prices) are written as they are and unquoted, so -5 stays a number.
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  let text = String(value).replace(/[;\t\r\n]+/g, ' ');
  if (/^[\s"']*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** A CSV line from a row of cells. */
export function csvRow(cells: readonly unknown[]): string {
  return cells.map(csvCell).join(',');
}
