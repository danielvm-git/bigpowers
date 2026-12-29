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
      while (sub.periodEnd <= date) renew(sub, book);
    }
  }

  return {
    subscribe,
    renewDue,
    subscription: (id) => ({ ...subscriptions.get(id) }),
    invoices: (id) => book.list(id),
  };
}
