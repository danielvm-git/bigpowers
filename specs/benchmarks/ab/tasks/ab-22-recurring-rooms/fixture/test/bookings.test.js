import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCalendar } from '../src/index.js';

const calendar = () => createCalendar({ rooms: { blue: 'Europe/Berlin' } });
const at = (h) => `2027-03-01T${h}:00.000Z`;

test('back-to-back bookings are fine', () => {
  const cal = calendar();
  cal.book({ roomId: 'blue', title: 'a', start: at('09:00'), end: at('10:00') });
  cal.book({ roomId: 'blue', title: 'b', start: at('10:00'), end: at('11:00') });
  assert.equal(cal.list('blue', at('00:00'), at('23:00')).length, 2);
});

test('an overlap reports the bookings in the way', () => {
  const cal = calendar();
  const a = cal.book({ roomId: 'blue', title: 'a', start: at('09:00'), end: at('10:00') });
  assert.throws(
    () => cal.book({ roomId: 'blue', title: 'b', start: at('09:59'), end: at('11:00') }),
    (e) => e.code === 'conflict' && e.conflicts[0] === a.id);
});
