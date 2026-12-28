import { applyPending, cancel, change, pause, resume } from './changes.js';
import { createInvoiceBook } from './invoices.js';
import { amountOf, chargeLine, renew } from './renewals.js';
import { createSubscriptions } from './subscriptions.js';

export { BillingError } from './errors.js';

export function createBilling({ taxRates = {} } = {}) {
  const subscriptions = createSubscriptions();
  const book = createInvoiceBook(taxRates);

  function subscribe(input) {
    const sub = subscriptions.create(input);
    if (sub.status === 'active') {
      book.issue(sub, sub.periodStart, [chargeLine(sub, amountOf(sub))]);
    }
    return { ...sub };
  }

  function renewDue(date) {
    for (const sub of subscriptions.all()) {
      while ((sub.status === 'active' || sub.status === 'trialing') && sub.periodEnd <= date) {
        if (sub.cancelAt) {
          sub.status = 'canceled';
          delete sub.pendingChange;
        } else {
          applyPending(sub);
          renew(sub, book);
        }
      }
    }
  }

  const act = (fn) => (id, ...args) => {
    fn(subscriptions.get(id), ...args);
    return { ...subscriptions.get(id) };
  };

  return {
    subscribe,
    renewDue,
    changeSubscription: act((sub, input, date) => change(sub, input, date, book)),
    pause: act((sub, date) => pause(sub, date)),
    resume: act((sub, date) => resume(sub, date, book)),
    cancel: act((sub, date, options) => cancel(sub, date, options)),
    subscription: (id) => ({ ...subscriptions.get(id) }),
    invoices: (id) => book.list(id),
  };
}
