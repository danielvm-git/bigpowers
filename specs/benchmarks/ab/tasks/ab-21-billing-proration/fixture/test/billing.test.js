import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBilling } from '../src/index.js';

test('a new subscription is invoiced with tax', () => {
  const billing = createBilling({ taxRates: { DE: 1900 } });
  const sub = billing.subscribe({ planId: 'basic', quantity: 2, country: 'DE', date: '2027-03-10' });
  assert.equal(billing.invoices(sub.id)[0].totalCents, 2142);
});

test('renewal returns to the anchor day after a short month', () => {
  const billing = createBilling();
  const sub = billing.subscribe({ planId: 'basic', date: '2027-01-31' });
  billing.renewDue('2027-03-31');
  assert.deepEqual(billing.invoices(sub.id).map((i) => i.date),
    ['2027-01-31', '2027-02-28', '2027-03-31']);
});

test('a trial is free until it ends', () => {
  const billing = createBilling();
  const sub = billing.subscribe({ planId: 'team', date: '2027-01-01' });
  assert.equal(billing.invoices(sub.id).length, 0);
  billing.renewDue('2027-01-15');
  assert.equal(billing.invoices(sub.id)[0].totalCents, 2500);
});
