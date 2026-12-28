import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBilling } from '../src/index.js';

function setup(input, taxRates) {
  const billing = createBilling({ taxRates });
  const { id } = billing.subscribe({ planId: 'basic', date: '2027-04-01', ...input });
  return { billing, id };
}
const last = (billing, id) => billing.invoices(id).at(-1);
const amounts = (invoice) => invoice.lines.map((l) => [l.kind, l.amountCents]);
const code = (c) => (error) => error.code === c;

test('regression: first invoice and renewal', () => {
  const { billing, id } = setup({ quantity: 3 });
  billing.renewDue('2027-05-01');
  assert.deepEqual(billing.invoices(id).map((i) => i.totalCents), [2700, 2700]);
});

test('regression: yearly plan renews after twelve months', () => {
  const { billing, id } = setup({ planId: 'basicYear', date: '2027-02-28' });
  billing.renewDue('2028-02-28');
  assert.equal(billing.invoices(id).length, 2);
});

test('regression: trial converts on its end date', () => {
  const { billing, id } = setup({ planId: 'team' });
  billing.renewDue('2027-04-15');
  assert.equal(last(billing, id).date, '2027-04-15');
});

test('upgrade prorates from the change date, with tax', () => {
  const { billing, id } = setup({ country: 'DE' }, { DE: 1900 });
  billing.changeSubscription(id, { planId: 'scale' }, '2027-04-11');
  const invoice = last(billing, id);
  assert.deepEqual(amounts(invoice), [['credit', -600], ['charge', 5267]]);
  assert.equal(invoice.taxCents, 887);
  assert.equal(billing.subscription(id).periodEnd, '2027-05-01');
});

test('each proration line is rounded half to even', () => {
  const { billing, id } = setup({ quantity: 1 });
  billing.changeSubscription(id, { quantity: 4 }, '2027-04-30');
  assert.deepEqual(amounts(last(billing, id)), [['credit', -30], ['charge', 120]]);
});

test('a downgrade waits for the renewal', () => {
  const { billing, id } = setup({ planId: 'scale' });
  billing.changeSubscription(id, { planId: 'basic' }, '2027-04-10');
  assert.equal(billing.subscription(id).planId, 'scale');
  assert.equal(billing.invoices(id).length, 1);
  billing.renewDue('2027-05-01');
  assert.equal(billing.subscription(id).planId, 'basic');
  assert.equal(last(billing, id).totalCents, 900);
});

test('omitted fields come from the subscription, not the pending change', () => {
  const { billing, id } = setup({ planId: 'scale', quantity: 2 });
  billing.changeSubscription(id, { planId: 'basic' }, '2027-04-10');
  billing.changeSubscription(id, { quantity: 1 }, '2027-04-11');
  billing.renewDue('2027-05-01');
  const { planId, quantity } = billing.subscription(id);
  assert.deepEqual([planId, quantity], ['scale', 1]);
});

test('changing back to the current plan clears the pending change', () => {
  const { billing, id } = setup({ planId: 'scale' });
  billing.changeSubscription(id, { planId: 'basic' }, '2027-04-10');
  billing.changeSubscription(id, { planId: 'scale' }, '2027-04-12');
  billing.renewDue('2027-05-01');
  assert.equal(billing.subscription(id).planId, 'scale');
  assert.equal(billing.invoices(id).length, 2);
});

test('monthly to yearly starts a new period on the change date', () => {
  const { billing, id } = setup({ planId: 'basic' });
  billing.changeSubscription(id, { planId: 'basicYear', quantity: 2 }, '2027-04-16');
  assert.deepEqual(amounts(last(billing, id)), [['credit', -450], ['charge', 18000]]);
  assert.equal(billing.subscription(id).periodEnd, '2028-04-16');
});

test('yearly to a dearer monthly plan leaves the excess as credit', () => {
  const { billing, id } = setup({ planId: 'basicYear', country: 'DE' }, { DE: 1900 });
  billing.changeSubscription(id, { planId: 'scale' }, '2027-04-02');
  const invoice = last(billing, id);
  assert.deepEqual([invoice.subtotalCents, invoice.taxCents, invoice.totalCents], [0, 0, 0]);
  assert.equal(billing.subscription(id).creditCents, 1075);
  billing.renewDue('2027-05-02');
  assert.equal(last(billing, id).subtotalCents, 6825);
});

test('changes during a trial are free and keep the trial end', () => {
  const { billing, id } = setup({ planId: 'team' });
  billing.changeSubscription(id, { planId: 'basic' }, '2027-04-05');
  assert.equal(billing.subscription(id).planId, 'basic');
  assert.equal(billing.subscription(id).periodEnd, '2027-04-15');
  assert.equal(billing.invoices(id).length, 0);
});

test('pause credits the unused share and stops renewals', () => {
  const { billing, id } = setup({ planId: 'scale' });
  billing.pause(id, '2027-04-21');
  billing.renewDue('2027-09-01');
  assert.equal(billing.invoices(id).length, 1);
  assert.equal(billing.subscription(id).creditCents, 2633);
});

test('resume sets a new anchor and uses the credit before tax', () => {
  const { billing, id } = setup({ planId: 'scale', country: 'DE' }, { DE: 1900 });
  billing.pause(id, '2027-04-21');
  billing.resume(id, '2027-08-31');
  const invoice = last(billing, id);
  assert.deepEqual(amounts(invoice), [['charge', 7900], ['balance', -2633]]);
  assert.equal(invoice.taxCents, 1001);
  billing.renewDue('2027-10-31');
  assert.deepEqual(billing.invoices(id).slice(-2).map((i) => i.date),
    ['2027-09-30', '2027-10-31']);
});

test('pausing applies a pending downgrade after crediting the old amount', () => {
  const { billing, id } = setup({ planId: 'scale' });
  billing.changeSubscription(id, { planId: 'basic' }, '2027-04-02');
  billing.pause(id, '2027-04-16');
  assert.equal(billing.subscription(id).creditCents, 3950);
  assert.equal(billing.subscription(id).planId, 'basic');
  billing.resume(id, '2027-05-01');
  assert.equal(last(billing, id).totalCents, 0);
  assert.equal(billing.subscription(id).creditCents, 3050);
});

test('a change while paused costs nothing', () => {
  const { billing, id } = setup();
  billing.pause(id, '2027-04-02');
  billing.changeSubscription(id, { planId: 'scale' }, '2027-06-01');
  assert.equal(billing.invoices(id).length, 1);
  assert.equal(billing.subscription(id).planId, 'scale');
});

test('cancel at period end keeps the subscription until then', () => {
  const { billing, id } = setup();
  billing.cancel(id, '2027-04-10', { atPeriodEnd: true });
  assert.equal(billing.subscription(id).status, 'active');
  assert.equal(billing.subscription(id).cancelAt, '2027-05-01');
  billing.renewDue('2027-07-01');
  assert.equal(billing.subscription(id).status, 'canceled');
  assert.equal(billing.invoices(id).length, 1);
});

test('an upgrade removes a scheduled cancel', () => {
  const { billing, id } = setup();
  billing.cancel(id, '2027-04-10', { atPeriodEnd: true });
  billing.changeSubscription(id, { planId: 'scale' }, '2027-04-11');
  billing.renewDue('2027-05-01');
  assert.equal(billing.subscription(id).status, 'active');
});

test('immediate cancel after a scheduled one credits the rest', () => {
  const { billing, id } = setup();
  billing.cancel(id, '2027-04-10', { atPeriodEnd: true });
  billing.cancel(id, '2027-04-16', {});
  assert.equal(billing.subscription(id).status, 'canceled');
  assert.equal(billing.subscription(id).creditCents, 450);
});

test('a canceled trial gets no credit', () => {
  const { billing, id } = setup({ planId: 'team' });
  billing.cancel(id, '2027-04-03');
  assert.equal(billing.subscription(id).creditCents, 0);
});

test('a date outside the period is refused and changes nothing', () => {
  const { billing, id } = setup();
  assert.throws(() => billing.changeSubscription(id, { planId: 'scale' }, '2027-05-01'),
    code('invalid_date'));
  assert.throws(() => billing.pause(id, '2027-03-31'), code('invalid_date'));
  assert.equal(billing.subscription(id).planId, 'basic');
});

test('state and input errors use the documented codes', () => {
  const { billing, id } = setup();
  assert.throws(() => billing.resume(id, '2027-04-02'), code('invalid_state'));
  assert.throws(() => billing.changeSubscription(id, { quantity: 0 }, '2027-04-02'),
    code('invalid_quantity'));
  assert.throws(() => billing.changeSubscription(id, { planId: 'gold' }, '2027-04-02'),
    code('not_found'));
  const trial = billing.subscribe({ planId: 'team', date: '2027-04-01' });
  assert.throws(() => billing.pause(trial.id, '2027-04-02'), code('invalid_state'));
});
