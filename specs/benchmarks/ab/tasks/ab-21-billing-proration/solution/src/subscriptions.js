import { BillingError } from './errors.js';
import { addDays, addMonths, dayOfMonth, parseDate } from './dates.js';
import { getPlan, monthsIn } from './plans.js';

export function createSubscriptions() {
  const byId = new Map();

  function create({ planId, quantity = 1, country = 'US', date }) {
    const plan = getPlan(planId);
    parseDate(date);
    if (!Number.isInteger(quantity) || quantity < 1) {
      throw new BillingError('invalid_quantity');
    }
    const trialEnd = plan.trialDays ? addDays(date, plan.trialDays) : null;
    const sub = {
      id: `sub_${byId.size + 1}`,
      planId,
      quantity,
      country,
      status: trialEnd ? 'trialing' : 'active',
      anchorDay: dayOfMonth(trialEnd ?? date),
      periodStart: date,
      periodEnd: trialEnd ?? addMonths(date, monthsIn(plan), dayOfMonth(date)),
      creditCents: 0,
    };
    byId.set(sub.id, sub);
    return sub;
  }

  function get(id) {
    const sub = byId.get(id);
    if (!sub) throw new BillingError('not_found', `unknown subscription: ${id}`);
    return sub;
  }

  return { create, get, all: () => [...byId.values()] };
}
