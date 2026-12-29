import assert from 'node:assert/strict';
import { test } from 'node:test';
import { billingApi } from '../src/routes.js';
import { createBilling } from '../src/index.js';

async function serve(t) {
  const server = billingApi(createBilling());
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  return async (method, path, body) => {
    const response = await fetch(url + path,
      { method, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    return [response.status, text ? JSON.parse(text) : null];
  };
}

test('unknown routes are 404', async (t) => {
  const call = await serve(t);
  assert.deepEqual(await call('GET', '/nope'), [404, { error: { code: 'no_route' } }]);
});

test('subscribing over HTTP issues an invoice', async (t) => {
  const call = await serve(t);
  const [, sub] = await call('POST', '/subscriptions', { planId: 'basic', date: '2027-01-01' });
  const [status, invoices] = await call('GET', `/subscriptions/${sub.id}/invoices`);
  assert.equal(status, 200);
  assert.equal(invoices[0].totalCents, 900);
  assert.equal((await call('GET', '/subscriptions/sub_9'))[0], 404);
});
