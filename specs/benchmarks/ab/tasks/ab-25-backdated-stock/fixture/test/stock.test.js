import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStock } from '../src/index.js';

test('issues take the oldest cost first', () => {
  const stock = createStock();
  stock.receive({ sku: 'nut', qty: 5, unitCents: 10, date: '2027-01-01' });
  stock.receive({ sku: 'nut', qty: 5, unitCents: 20, date: '2027-01-02' });
  const { id } = stock.issue({ sku: 'nut', qty: 7, date: '2027-01-03' });
  assert.equal(stock.issueCostCents(id), 90);
  assert.equal(stock.valueCents('nut'), 60);
});

test('a shortage is refused', () => {
  const stock = createStock();
  assert.throws(() => stock.issue({ sku: 'nut', qty: 1, date: '2027-01-01' }),
    (e) => e.code === 'shortage' && e.movementId === null);
});
