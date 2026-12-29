import assert from 'node:assert/strict';
import { test } from 'node:test';
import { statementText } from '../src/statement.js';

test('a statement lists invoices and a total', () => {
  const invoice = { number: 'INV-0001', date: '2027-01-01', subtotalCents: 900, totalCents: 1071 };
  const lines = statementText([invoice, { ...invoice, number: 'INV-0002' }]).split('\n');
  assert.equal(lines.length, 3);
  assert.equal(lines.at(-1), 'TOTAL 21.42');
});
