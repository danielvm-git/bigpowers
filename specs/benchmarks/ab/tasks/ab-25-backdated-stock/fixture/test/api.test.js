import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stockApi } from '../src/routes.js';
import { createStock } from '../src/index.js';

async function serve(t) {
  const server = stockApi(createStock());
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

test('stock moves over HTTP', async (t) => {
  const call = await serve(t);
  await call('POST', '/receipts', { sku: 'nut', qty: 3, unitCents: 10, date: '2027-01-01' });
  assert.equal((await call('POST', '/issues', { sku: 'nut', qty: 4, date: '2027-01-02' }))[0], 409);
  assert.deepEqual(await call('GET', '/skus/nut'), [200, { onHand: 3, valueCents: 30 }]);
});
