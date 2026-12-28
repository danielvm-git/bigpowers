import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sheetApi } from '../src/routes.js';
import { createSheet } from '../src/sheet.js';

async function serve(t) {
  const server = sheetApi(createSheet());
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

test('cells are written and read over HTTP', async (t) => {
  const call = await serve(t);
  await call('PUT', '/cells/A1', { input: '2' });
  await call('PUT', '/cells/B1', { input: '=A1*3' });
  assert.deepEqual(await call('GET', '/cells/B1'), [200, { value: 6, input: '=A1*3' }]);
});
