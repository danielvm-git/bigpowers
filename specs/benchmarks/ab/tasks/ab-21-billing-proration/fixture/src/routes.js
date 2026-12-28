import { createApi } from './server.js';

export function billingApi(billing) {
  return createApi([
    ['POST', '/subscriptions', ({ body }) => billing.subscribe(body)],
    ['GET', '/subscriptions/:id', ({ params }) => billing.subscription(params.id)],
    ['GET', '/subscriptions/:id/invoices', ({ params }) => billing.invoices(params.id)],
    ['POST', '/renewals', ({ body }) => billing.renewDue(body.date)],
  ]);
}
