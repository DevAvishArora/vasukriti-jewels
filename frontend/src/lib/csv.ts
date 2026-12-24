/**
 * One CSV cell for files the admin downloads and opens in Excel or Google Sheets.
 *
 * Text that starts with =, +, -, @, a tab or a carriage return (after any spaces) is a formula
 * to a spreadsheet: a product name such as `=HYPERLINK("https://…","Open")` would run when the
 * file is opened. Such text gets a leading apostrophe, which the spreadsheet shows as plain text.
 * Real numbers (stock, prices) are written as they are, so a negative number stays a number.
 * Then the usual quoting applies: a cell with a comma, quote or line break is wrapped in quotes,
 * and quotes inside it are doubled.
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  let text = String(value);
  if (/^\s*[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** A CSV line from a row of cells. */
export function csvRow(cells: readonly unknown[]): string {
  return cells.map(csvCell).join(',');
}
