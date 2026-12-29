import { BillingError } from './errors.js';

const DAY = 86_400_000;

export function parseDate(text) {
  const ms = Date.parse(`${text}T00:00:00Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== text) {
    throw new BillingError('invalid_date', `bad date: ${text}`);
  }
  return ms;
}

export const daysBetween = (from, to) => (parseDate(to) - parseDate(from)) / DAY;

export const addDays = (date, days) =>
  new Date(parseDate(date) + days * DAY).toISOString().slice(0, 10);

export const dayOfMonth = (date) => Number(date.slice(8, 10));

/** The date `months` after `date`, on `anchorDay` or the month's last day. */
export function addMonths(date, months, anchorDay) {
  const d = new Date(parseDate(date));
  const first = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1);
  const f = new Date(first);
  const last = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(first + (Math.min(anchorDay, last) - 1) * DAY).toISOString().slice(0, 10);
}
