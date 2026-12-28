import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toIcs } from '../src/ics.js';

test('entries become events with escaped titles', () => {
  const ics = toIcs([{ id: 'b1', title: 'a, b', start: '2027-01-01T10:00:00.000Z',
    end: '2027-01-01T11:00:00.000Z' }]);
  assert.match(ics, /DTSTART:20270101T100000Z/);
  assert.match(ics, /SUMMARY:a\\, b/);
});
