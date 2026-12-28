import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStock } from '../src/index.js';
import { valuationReport } from '../src/valuation.js';

test('the valuation lists SKUs in order with a total', () => {
  const stock = createStock();
  stock.receive({ sku: 'nut', qty: 2, unitCents: 10, date: '2027-01-01' });
  stock.receive({ sku: 'bolt', qty: 1, unitCents: 5, date: '2027-01-01' });
  const lines = valuationReport(stock, ['nut', 'bolt']).split('\n');
  assert.match(lines[0], /^bolt/);
  assert.match(lines[2], /0\.25$/);
});
