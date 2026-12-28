import assert from 'node:assert/strict';
import { test } from 'node:test';
import { roomsApi } from '../src/routes.js';
import { createCalendar } from '../src/index.js';

async function serve(t) {
  const server = roomsApi(createCalendar({ rooms: { blue: 'Europe/Berlin' } }));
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

test('booking over HTTP, then a conflict', async (t) => {
  const call = await serve(t);
  const slot = { title: 'a', start: '2027-01-01T10:00Z', end: '2027-01-01T11:00Z' };
  assert.equal((await call('POST', '/rooms/blue/bookings', slot))[0], 200);
  assert.equal((await call('POST', '/rooms/blue/bookings', slot))[0], 409);
});
