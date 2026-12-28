import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStock } from '../src/index.js';

const day = (n) => `2027-01-${String(n).padStart(2, '0')}`;
const code = (c, movementId) => (e) =>
  e.code === c && (movementId === undefined || e.movementId === movementId);

function setup() {
  const stock = createStock();
  const receive = (d, qty, unitCents) =>
    stock.receive({ sku: 'nut', qty, unitCents, date: day(d) }).id;
  const issue = (d, qty) => stock.issue({ sku: 'nut', qty, date: day(d) }).id;
  const count = (d, qty) => stock.count({ sku: 'nut', qty, date: day(d) }).id;
  const state = (o) => [stock.onHand('nut', o), stock.valueCents('nut', o)];
  return { stock, receive, issue, count, state };
}

test('regression: FIFO over two receipts', () => {
  const { stock, receive, issue, state } = setup();
  receive(1, 5, 10);
  receive(2, 5, 20);
  assert.equal(stock.issueCostCents(issue(3, 7)), 90);
  assert.deepEqual(state(), [3, 60]);
});

test('regression: bad input is invalid', () => {
  const { receive } = setup();
  assert.throws(() => receive(1, 0, 10), code('invalid'));
  assert.throws(() => receive(32, 1, 10), code('invalid'));
});

test('a late receipt changes the cost of a later issue', () => {
  const { stock, receive, issue, state } = setup();
  receive(5, 5, 20);
  const out = issue(10, 4);
  receive(1, 5, 10);
  assert.equal(stock.issueCostCents(out), 40);
  assert.deepEqual(state(), [6, 110]);
});

test('an issue cannot use stock that arrives later', () => {
  const { stock, receive, issue } = setup();
  receive(5, 5, 10);
  assert.throws(() => issue(4, 1), code('shortage', null));
  assert.equal(stock.revision(), 1);
});

test('a backdated issue that starves a later one names it', () => {
  const { receive, issue, state } = setup();
  receive(1, 5, 10);
  const later = issue(9, 4);
  assert.throws(() => issue(2, 2), code('shortage', later));
  assert.deepEqual(state(), [1, 10]);
});

test('one date keeps entry order, also for shortages', () => {
  const { receive, issue } = setup();
  assert.throws(() => issue(1, 1), code('shortage', null));
  receive(1, 1, 10);
  issue(1, 1);
});

test('history follows the processing order', () => {
  const { stock, receive, issue } = setup();
  receive(3, 4, 10);
  const out = issue(8, 1);
  const early = receive(2, 1, 5);
  assert.deepEqual(stock.history('nut').map((r) => [r.id, r.balance]),
    [[early, 1], ['m1', 5], [out, 4]]);
  assert.equal(stock.issueCostCents(out), 5);
});

test('amend recomputes, and moving a date keeps first-entry order', () => {
  const { stock, receive, issue } = setup();
  const first = receive(5, 2, 10);
  receive(2, 2, 30);
  const out = issue(9, 2);
  assert.equal(stock.issueCostCents(out), 60);
  stock.amend(first, { date: day(2), unitCents: 11 });
  assert.equal(stock.issueCostCents(out), 22);
});

test('a refused removal changes nothing', () => {
  const { stock, receive, issue, state } = setup();
  const lot = receive(1, 5, 10);
  const out = issue(2, 3);
  assert.throws(() => stock.remove(lot), code('shortage', out));
  assert.deepEqual(state(), [2, 20]);
  stock.remove(out);
  stock.remove(lot);
  assert.throws(() => stock.remove(lot), code('not_found'));
});

test('unit cost cannot be set on an issue', () => {
  const { stock, receive, issue } = setup();
  receive(1, 2, 10);
  assert.throws(() => stock.amend(issue(2, 1), { unitCents: 3 }), code('invalid'));
});

test('a count books the difference at the end of its day', () => {
  const { stock, receive, issue, count, state } = setup();
  receive(1, 5, 10);
  const take = count(3, 4);
  issue(3, 1);
  assert.deepEqual(state(), [4, 40]);
  assert.equal(stock.history('nut').at(-1).qty, 0);
  assert.equal(stock.issueCostCents(take), 0);
});

test('missing stock leaves oldest first and has a cost', () => {
  const { stock, receive, count, state } = setup();
  receive(1, 3, 10);
  receive(2, 3, 20);
  assert.equal(stock.issueCostCents(count(4, 2)), 50);
  assert.deepEqual(state(), [2, 40]);
});

test('extra stock takes the newest receipt cost as of the count', () => {
  const { receive, count, state } = setup();
  receive(2, 1, 20);
  receive(1, 1, 10);
  receive(9, 1, 99);
  count(5, 4);
  assert.deepEqual(state({ date: day(5) }), [4, 70]);
});

test('a count stays true when earlier paperwork changes', () => {
  const { stock, receive, count, state } = setup();
  const lot = receive(1, 5, 10);
  count(3, 4);
  stock.amend(lot, { qty: 2 });
  assert.deepEqual(state(), [4, 40]);
  stock.remove(lot);
  assert.deepEqual(state(), [4, 0]);
});

test('the last entered count of a day wins', () => {
  const { stock, count } = setup();
  const first = count(3, 9);
  count(3, 2);
  assert.equal(stock.onHand('nut'), 2);
  assert.deepEqual(stock.history('nut').map((r) => r.qty), [2]);
  assert.throws(() => stock.issueCostCents(first), code('not_found'));
});

test('a count can make a later issue possible and is protected', () => {
  const { stock, issue, count } = setup();
  const take = count(1, 3);
  const out = issue(2, 3);
  assert.throws(() => stock.amend(take, { qty: 2 }), code('shortage', out));
  assert.throws(() => stock.remove(take), code('shortage', out));
});

test('revisions count only real changes', () => {
  const { stock, receive, issue } = setup();
  const lot = receive(1, 2, 10);
  stock.amend(lot, { qty: 2 });
  assert.throws(() => issue(2, 5), code('shortage'));
  assert.equal(stock.revision(), 1);
  stock.amend(lot, { qty: 3 });
  assert.equal(stock.revision(), 2);
});

test('ids are not used up by refused calls', () => {
  const { receive, issue } = setup();
  assert.throws(() => issue(1, 1), code('shortage'));
  assert.equal(receive(1, 1, 1), 'm1');
});

test('as known at an earlier revision', () => {
  const { stock, receive, issue, state } = setup();
  receive(5, 5, 20);
  const out = issue(10, 4);
  const late = receive(1, 5, 10);
  assert.equal(stock.issueCostCents(out, { revision: 2 }), 80);
  stock.remove(late);
  assert.equal(stock.issueCostCents(out, { revision: 3 }), 40);
  assert.deepEqual(state({ revision: 0 }), [0, 0]);
  assert.deepEqual(state({ revision: 3, date: day(5) }), [10, 150]);
});

test('a removed movement is still there in the past only', () => {
  const { stock, receive, issue } = setup();
  receive(1, 2, 10);
  const out = issue(2, 1);
  stock.remove(out);
  assert.equal(stock.issueCostCents(out, { revision: 2 }), 10);
  assert.throws(() => stock.issueCostCents(out), code('not_found'));
  assert.throws(() => stock.issueCostCents(out, { date: day(9), revision: 1 }), code('not_found'));
});

test('a date view ignores later movements', () => {
  const { stock, receive, issue, state } = setup();
  receive(1, 5, 10);
  const out = issue(8, 5);
  assert.deepEqual(state({ date: day(7) }), [5, 50]);
  assert.throws(() => stock.issueCostCents(out, { date: day(7) }), code('not_found'));
});
