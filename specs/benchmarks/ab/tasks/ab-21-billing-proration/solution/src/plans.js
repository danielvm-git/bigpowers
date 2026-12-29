import { BillingError } from './errors.js';

export const PLANS = {
  basic: { id: 'basic', interval: 'month', priceCents: 900, trialDays: 0 },
  team: { id: 'team', interval: 'month', priceCents: 2500, trialDays: 14 },
  scale: { id: 'scale', interval: 'month', priceCents: 7900, trialDays: 0 },
  basicYear: { id: 'basicYear', interval: 'year', priceCents: 9000, trialDays: 0 },
  teamYear: { id: 'teamYear', interval: 'year', priceCents: 27000, trialDays: 0 },
};

export function getPlan(id) {
  if (!Object.hasOwn(PLANS, id)) throw new BillingError('not_found', `unknown plan: ${id}`);
  return PLANS[id];
}

export const monthsIn = (plan) => (plan.interval === 'year' ? 12 : 1);
