/**
 * Deterministic CSV export helpers with spreadsheet formula-injection guards.
 * Spreadsheet applications evaluate cells beginning with = + - @ (or tab/CR)
 * as formulas; untrusted identity metadata must never be exported that way.
 */

const FORMULA_TRIGGER = /^[=+\-@\t\r]/;
// Unicode formula lookalikes (full-width ＝ ＋ － ＠, small ﹦, superscript ⁼)
// fold to ASCII under NFKC; the trigger test runs on the folded form while
// csvCell quotes the original cell text.
const CSV_ROW_SPLITTERS = /[",\r\n\u0085\u2028\u2029\uFEFF]/;
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u2028\u2029\uFEFF]/g;

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = typeof value === 'string' ? value : String(value);
  text = text.replace(CONTROL_CHARS, '');
  if (FORMULA_TRIGGER.test(text.normalize('NFKC'))) {
    text = `'${text}`;
  }
  if (CSV_ROW_SPLITTERS.test(text) || /^\s|\s$/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function rowsToCsv(rows: ReadonlyArray<ReadonlyArray<unknown>>): string {
  return rows.map((row) => row.map((cell) => csvCell(cell)).join(',')).join('\r\n');
}

export function rowsToCsvWithBom(rows: ReadonlyArray<ReadonlyArray<unknown>>): string {
  return `\uFEFF${rowsToCsv(rows)}`;
}
