import { BillingError } from './errors.js';
import { addMonths, dayOfMonth, daysBetween, parseDate } from './dates.js';
import { divideCents } from './money.js';
import { getPlan, monthsIn } from './plans.js';
import { amountOf, chargeLine } from './renewals.js';

const monthlyValue = (s) => amountOf(s) / monthsIn(getPlan(s.planId));

const unused = (sub, date) =>
  divideCents(amountOf(sub) * daysBetween(date, sub.periodEnd),
    daysBetween(sub.periodStart, sub.periodEnd));

function requireInPeriod(sub, date) {
  parseDate(date);
  if (date < sub.periodStart || date >= sub.periodEnd) throw new BillingError('invalid_date');
}

const creditLine = (sub, date) => ({
  kind: 'credit', planId: sub.planId, quantity: sub.quantity, amountCents: -unused(sub, date),
});

function startPeriod(sub, date) {
  sub.periodStart = date;
  sub.anchorDay = dayOfMonth(date);
  sub.periodEnd = addMonths(date, monthsIn(getPlan(sub.planId)), sub.anchorDay);
}

function applyNow(sub, next, date, book) {
  const credit = creditLine(sub, date);
  const switches = getPlan(sub.planId).interval !== getPlan(next.planId).interval;
  Object.assign(sub, next);
  delete sub.cancelAt;
  if (switches) {
    startPeriod(sub, date);
    book.issue(sub, date, [credit, chargeLine(sub, amountOf(sub))]);
    return;
  }
  const charge = chargeLine(sub, unused(sub, date));
  if (credit.amountCents + charge.amountCents !== 0) book.issue(sub, date, [credit, charge]);
}

export function change(sub, input, date, book) {
  if (sub.status === 'canceled') throw new BillingError('invalid_state');
  const next = { planId: input.planId ?? sub.planId, quantity: input.quantity ?? sub.quantity };
  getPlan(next.planId);
  if (!Number.isInteger(next.quantity) || next.quantity < 1) {
    throw new BillingError('invalid_quantity');
  }
  if (sub.status === 'paused') {
    parseDate(date);
    Object.assign(sub, next);
    return;
  }
  requireInPeriod(sub, date);
  delete sub.pendingChange;
  if (next.planId === sub.planId && next.quantity === sub.quantity) return;
  if (sub.status === 'trialing') Object.assign(sub, next);
  else if (monthlyValue(next) < monthlyValue(sub)) sub.pendingChange = next;
  else applyNow(sub, next, date, book);
}

export function applyPending(sub) {
  Object.assign(sub, sub.pendingChange);
  delete sub.pendingChange;
}

export function pause(sub, date) {
  if (sub.status !== 'active') throw new BillingError('invalid_state');
  requireInPeriod(sub, date);
  sub.creditCents += unused(sub, date);
  applyPending(sub);
  delete sub.cancelAt;
  sub.status = 'paused';
  sub.pausedOn = date;
}

export function resume(sub, date, book) {
  if (sub.status !== 'paused') throw new BillingError('invalid_state');
  parseDate(date);
  if (date < sub.pausedOn) throw new BillingError('invalid_date');
  sub.status = 'active';
  delete sub.pausedOn;
  startPeriod(sub, date);
  book.issue(sub, date, [chargeLine(sub, amountOf(sub))]);
}

export function cancel(sub, date, { atPeriodEnd = false } = {}) {
  if (sub.status === 'canceled') throw new BillingError('invalid_state');
  if (sub.status === 'paused') parseDate(date);
  else requireInPeriod(sub, date);
  if (atPeriodEnd && sub.status !== 'paused') {
    sub.cancelAt = sub.periodEnd;
    return;
  }
  if (sub.status === 'active') sub.creditCents += unused(sub, date);
  delete sub.pendingChange;
  delete sub.cancelAt;
  sub.status = 'canceled';
}
