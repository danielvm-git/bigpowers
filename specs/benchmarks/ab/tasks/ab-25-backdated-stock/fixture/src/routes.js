import { createApi } from './server.js';

export function stockApi(stock) {
  return createApi([
    ['POST', '/receipts', ({ body }) => stock.receive(body)],
    ['POST', '/issues', ({ body }) => stock.issue(body)],
    ['GET', '/skus/:sku', ({ params }) =>
      ({ onHand: stock.onHand(params.sku), valueCents: stock.valueCents(params.sku) })],
    ['GET', '/skus/:sku/history', ({ params }) => stock.history(params.sku)],
  ]);
}
