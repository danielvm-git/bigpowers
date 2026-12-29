import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCalendar } from '../src/index.js';

const calendar = () => createCalendar({
  rooms: { blue: 'Europe/Berlin', red: 'America/New_York' },
});
const all = (cal, room = 'blue') => cal.list(room, '2026-01-01T00:00:00Z', '2032-01-01T00:00:00Z');
const starts = (cal, room) => all(cal, room).map((o) => o.start.slice(0, 16));
const series = (cal, start, rule, extra) =>
  cal.bookSeries({ roomId: 'blue', title: 't', start, minutes: 60, rule, ...extra }).id;
const code = (c) => (e) => e.code === c;

test('regression: single bookings list in order without series fields', () => {
  const cal = calendar();
  cal.book({ roomId: 'blue', title: 'b', start: '2027-01-02T10:00Z', end: '2027-01-02T11:00Z' });
  cal.book({ roomId: 'blue', title: 'a', start: '2027-01-01T10:00Z', end: '2027-01-01T11:00Z' });
  assert.deepEqual(all(cal).map((b) => b.title), ['a', 'b']);
  assert.equal('seriesId' in all(cal)[0], false);
});

test('regression: cancelling a single booking frees the slot', () => {
  const cal = calendar();
  const slot = { roomId: 'blue', title: 'a', start: '2027-01-01T10:00Z', end: '2027-01-01T11:00Z' };
  cal.cancel(cal.book(slot).id);
  cal.book(slot);
  assert.equal(all(cal).length, 1);
});

test('wall-clock time survives the change to summer time', () => {
  const cal = calendar();
  series(cal, '2027-03-27T09:00', { freq: 'daily', count: 3 });
  assert.deepEqual(starts(cal),
    ['2027-03-27T08:00', '2027-03-28T07:00', '2027-03-29T07:00']);
});

test('a time in the gap moves later by the jump', () => {
  const cal = calendar();
  series(cal, '2027-03-28T02:30', { freq: 'daily', count: 1 });
  assert.deepEqual(starts(cal), ['2027-03-28T01:30']);
});

test('a repeated time means the first one', () => {
  const cal = calendar();
  series(cal, '2027-10-31T02:30', { freq: 'daily', count: 1 });
  series(cal, '2027-11-07T01:30', { freq: 'daily', count: 1 }, { roomId: 'red' });
  assert.deepEqual(starts(cal), ['2027-10-31T00:30']);
  assert.deepEqual(starts(cal, 'red'), ['2027-11-07T05:30']);
});

test('minutes are elapsed time across a change', () => {
  const cal = calendar();
  series(cal, '2027-03-28T01:30', { freq: 'daily', count: 1 }, { minutes: 120 });
  assert.equal(all(cal)[0].end, '2027-03-28T02:30:00.000Z');
});

test('weekly pattern starts mid-week and counts interval weeks', () => {
  const cal = calendar();
  series(cal, '2027-06-03T12:00',
    { freq: 'weekly', interval: 2, byDay: ['TH', 'MO'], count: 4 });
  assert.deepEqual(starts(cal).map((s) => s.slice(5, 10)), ['06-03', '06-14', '06-17', '06-28']);
});

test('the 31st skips short months and count counts real ones', () => {
  const cal = calendar();
  series(cal, '2027-01-31T12:00', { freq: 'monthly', count: 4 });
  assert.deepEqual(starts(cal).map((s) => s.slice(5, 10)), ['01-31', '03-31', '05-31', '07-31']);
});

test('byMonthDay -1 is the last day of every month', () => {
  const cal = calendar();
  series(cal, '2027-01-31T12:00', { freq: 'monthly', byMonthDay: -1, until: '2027-04-30' });
  assert.deepEqual(starts(cal).map((s) => s.slice(5, 10)), ['01-31', '02-28', '03-31', '04-30']);
});

test('until includes the local day even when the UTC day differs', () => {
  const cal = calendar();
  series(cal, '2027-05-01T21:00', { freq: 'daily', until: '2027-05-02' }, { roomId: 'red' });
  assert.equal(all(cal, 'red').length, 2);
});

test('bad rules are refused', () => {
  const cal = calendar();
  const bad = [
    { freq: 'daily' }, { freq: 'daily', count: 2, until: '2027-02-01' },
    { freq: 'daily', count: 501 }, { freq: 'weekly', byDay: ['TU'], count: 2 },
    { freq: 'monthly', byMonthDay: 5, count: 2 }, { freq: 'yearly', count: 1 },
  ];
  for (const rule of bad) {
    assert.throws(() => series(cal, '2027-01-04T10:00', rule), code('invalid_rule'));
  }
  assert.equal(all(cal).length, 0);
});

test('list gives ids, the original start and UTC instants', () => {
  const cal = calendar();
  series(cal, '2027-07-01T10:00', { freq: 'daily', count: 1 });
  assert.deepEqual(all(cal)[0], {
    id: 's1', seriesId: 's1', occurrence: '2027-07-01T10:00', roomId: 'blue', title: 't',
    start: '2027-07-01T08:00:00.000Z', end: '2027-07-01T09:00:00.000Z',
  });
});

test('a conflicting series is refused whole and uses no id', () => {
  const cal = calendar();
  cal.book({ roomId: 'blue', title: 'a', start: '2027-07-03T08:30Z', end: '2027-07-03T09:00Z' });
  assert.throws(() => series(cal, '2027-07-01T10:00', { freq: 'daily', count: 5 }),
    (e) => e.code === 'conflict' && e.conflicts.join() === 'b1');
  assert.equal(all(cal).length, 1);
  assert.equal(series(cal, '2027-08-01T10:00', { freq: 'daily', count: 1 }), 's1');
});

test('a single booking cannot overlap an occurrence', () => {
  const cal = calendar();
  series(cal, '2027-07-01T10:00', { freq: 'daily', count: 3 });
  assert.throws(() => cal.book(
    { roomId: 'blue', title: 'x', start: '2027-07-02T08:59Z', end: '2027-07-02T10:00Z' }),
  (e) => e.code === 'conflict' && e.conflicts.join() === 's1');
});

test('a cancelled occurrence frees its slot and is gone for good', () => {
  const cal = calendar();
  const id = series(cal, '2027-07-01T10:00', { freq: 'daily', count: 3 });
  cal.cancelOccurrence(id, '2027-07-02T10:00');
  assert.equal(all(cal).length, 2);
  cal.book({ roomId: 'blue', title: 'x', start: '2027-07-02T08:00Z', end: '2027-07-02T09:00Z' });
  assert.throws(() => cal.cancelOccurrence(id, '2027-07-02T10:00'), code('not_found'));
  assert.throws(() => cal.moveOccurrence(id, '2027-07-09T10:00', {}), code('not_found'));
});

test('a move may overlap its own old place and keeps its name', () => {
  const cal = calendar();
  const id = series(cal, '2027-07-01T10:00', { freq: 'daily', count: 2 });
  cal.moveOccurrence(id, '2027-07-01T10:00', { start: '2027-07-01T10:30' });
  cal.moveOccurrence(id, '2027-07-01T10:00', { minutes: 30 });
  const [first] = all(cal);
  assert.deepEqual([first.occurrence, first.start, first.end],
    ['2027-07-01T10:00', '2027-07-01T08:30:00.000Z', '2027-07-01T09:00:00.000Z']);
});

test('a move onto a sibling is refused and changes nothing', () => {
  const cal = calendar();
  const id = series(cal, '2027-07-01T10:00', { freq: 'daily', count: 2 });
  assert.throws(() => cal.moveOccurrence(id, '2027-07-01T10:00', { start: '2027-07-02T10:15' }),
    code('conflict'));
  assert.equal(all(cal)[0].start, '2027-07-01T08:00:00.000Z');
});

test('changeFollowing splits, renames and keeps the total', () => {
  const cal = calendar();
  const id = series(cal, '2027-07-01T10:00', { freq: 'daily', count: 4 });
  const split = cal.changeFollowing(id, '2027-07-03T10:00', { start: '15:00', title: 'new' });
  assert.equal(split.id, 's2');
  assert.deepEqual(all(cal).map((o) => [o.seriesId, o.title, o.occurrence.slice(8)]), [
    ['s1', 't', '01T10:00'], ['s1', 't', '02T10:00'],
    ['s2', 'new', '03T15:00'], ['s2', 'new', '04T15:00'],
  ]);
});

test('a split keeps cancellations and drops moves from that point', () => {
  const cal = calendar();
  const id = series(cal, '2027-07-01T10:00', { freq: 'daily', count: 5 });
  cal.moveOccurrence(id, '2027-07-01T10:00', { start: '2027-07-01T12:00' });
  cal.moveOccurrence(id, '2027-07-04T10:00', { start: '2027-07-04T13:00' });
  cal.cancelOccurrence(id, '2027-07-03T10:00');
  cal.changeFollowing(id, '2027-07-03T10:00', { start: '11:00' });
  assert.deepEqual(starts(cal), ['2027-07-01T10:00', '2027-07-02T08:00',
    '2027-07-04T09:00', '2027-07-05T09:00']);
});

test('a refused split leaves the series and the ids alone', () => {
  const cal = calendar();
  const id = series(cal, '2027-07-01T10:00', { freq: 'daily', count: 3 });
  cal.book({ roomId: 'blue', title: 'a', start: '2027-07-03T12:00Z', end: '2027-07-03T13:00Z' });
  assert.throws(() => cal.changeFollowing(id, '2027-07-02T10:00', { start: '14:00' }),
    code('conflict'));
  assert.equal(all(cal).filter((o) => o.seriesId === id).length, 3);
  assert.equal(series(cal, '2027-09-01T10:00', { freq: 'daily', count: 1 }), 's2');
});

test('a split at the first occurrence empties the old series', () => {
  const cal = calendar();
  const id = series(cal, '2027-07-01T10:00', { freq: 'daily', count: 2 });
  cal.changeFollowing(id, '2027-07-01T10:00', { minutes: 30 });
  assert.deepEqual(all(cal).map((o) => o.seriesId), ['s2', 's2']);
});
