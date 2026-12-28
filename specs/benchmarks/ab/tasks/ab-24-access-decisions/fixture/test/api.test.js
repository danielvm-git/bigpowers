import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accessApi } from '../src/routes.js';
import { createAccess } from '../src/index.js';

async function serve(t) {
  const server = accessApi(createAccess());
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

test('a rule granted over HTTP is checked', async (t) => {
  const call = await serve(t);
  await call('POST', '/rules', { subject: 'user:ann', action: 'read', resource: '/a' });
  assert.deepEqual(await call('GET', '/check?user=user:ann&action=read&resource=/a'),
    [200, { allowed: true }]);
});
