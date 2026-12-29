import { addMonths } from './dates.js';
import { getPlan, monthsIn } from './plans.js';

export const amountOf = (sub) => getPlan(sub.planId).priceCents * sub.quantity;

export const chargeLine = (sub, amountCents) => ({
  kind: 'charge',
  planId: sub.planId,
  quantity: sub.quantity,
  amountCents,
});

/** Move an active or trialing subscription into its next period and invoice it. */
export function renew(sub, book) {
  const start = sub.periodEnd;
  sub.status = 'active';
  sub.periodStart = start;
  sub.periodEnd = addMonths(start, monthsIn(getPlan(sub.planId)), sub.anchorDay);
  book.issue(sub, start, [chargeLine(sub, amountOf(sub))]);
}
