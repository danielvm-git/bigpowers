import { StockError } from './errors.js';

const invalid = () => { throw new StockError('invalid'); };

export function checkDate(date) {
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== date) invalid();
}

export function checkSku(sku) {
  if (typeof sku !== 'string' || !sku) invalid();
}

export function checkQty(qty, min = 1) {
  if (!Number.isInteger(qty) || qty < min) invalid();
}

export const checkCents = (cents) => checkQty(cents, 0);
