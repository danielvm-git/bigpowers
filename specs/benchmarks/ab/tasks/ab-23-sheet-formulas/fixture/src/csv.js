import { columnName } from './refs.js';

const quote = (value) => {
  const text = value === null ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** The values of the block from A1 to the given size, as CSV. */
export function toCsv(sheet, columns, rows) {
  return Array.from({ length: rows }, (_, r) =>
    Array.from({ length: columns }, (_, c) =>
      quote(sheet.get(`${columnName(c + 1)}${r + 1}`))).join(',')).join('\n');
}

/** Set cells from simple CSV (no quoted newlines), starting at A1. */
export function fromCsv(sheet, text) {
  text.split('\n').forEach((line, r) => {
    const fields = line.match(/("(?:[^"]|"")*"|[^,]*)(,|$)/g) ?? [];
    fields.slice(0, line.endsWith(',') ? undefined : -1).forEach((field, c) => {
      const bare = field.replace(/,$/, '');
      const input = bare.startsWith('"') ? bare.slice(1, -1).replaceAll('""', '"') : bare;
      sheet.set(`${columnName(c + 1)}${r + 1}`, input);
    });
  });
}
