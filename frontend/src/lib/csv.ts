/**
 * One CSV cell for files the admin downloads and opens in Excel or Google Sheets.
 *
 * Spreadsheets run text that starts with =, +, -, @, a tab or a carriage return as a formula: a
 * product name such as `=HYPERLINK("https://…","Open")` would run when the file is opened. So:
 *  - text that starts with one of them (after any spaces) gets a leading apostrophe;
 *  - a trigger after a comma, semicolon or tab inside the text gets one too (`Ring;=1+1` becomes
 *    `Ring;'=1+1`), because Excel in a semicolon locale splits the cell there;
 *  - every text cell is quoted (quotes inside doubled), so no separator in it splits it.
 * The apostrophe shows as plain text. Real numbers (stock, prices) are written as they are and
 * unquoted, so a negative number stays a number.
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  let text = String(value);
  if (/^\s*[=+\-@\t\r]/.test(text)) text = `'${text}`;
  text = text.replace(/([,;\t])(\s*)(?=[=+\-@])/g, "$1$2'");
  return `"${text.replace(/"/g, '""')}"`;
}

/** A CSV line from a row of cells. */
export function csvRow(cells: readonly unknown[]): string {
  return cells.map(csvCell).join(',');
}
