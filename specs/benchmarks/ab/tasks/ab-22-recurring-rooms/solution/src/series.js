import { BookingError } from './errors.js';
import { overlaps } from './intervals.js';
import { toInstant } from './local.js';
import { expand } from './rules.js';

export function createSeriesStore(rooms, singles) {
  const all = new Map();
  let next = 1;

  function occurrencesOf(series) {
    const zone = rooms[series.roomId];
    return series.dates.filter((d) => !series.cancelled.has(d)).map((occurrence) => {
      const move = series.moves.get(occurrence);
      const start = toInstant(move?.start ?? occurrence, zone);
      return {
        id: series.id, seriesId: series.id, occurrence, roomId: series.roomId,
        title: series.title, start, end: start + (move?.minutes ?? series.minutes) * 60_000,
      };
    });
  }

  const inRoom = (roomId) =>
    [...all.values()].filter((s) => s.roomId === roomId).flatMap(occurrencesOf);

  function refuseConflicts(roomId, slots, ignore = () => false) {
    const taken = [...singles(roomId), ...inRoom(roomId)].filter((t) => !ignore(t));
    const conflicts = [...new Set(
      taken.filter((t) => slots.some((s) => overlaps(s, t))).map((t) => t.id))].sort();
    if (conflicts.length) throw new BookingError('conflict', { conflicts });
  }

  function find(seriesId, occurrence, { allowCancelled = false } = {}) {
    const series = all.get(seriesId);
    if (!series || !series.dates.includes(occurrence)
      || (!allowCancelled && series.cancelled.has(occurrence))) {
      throw new BookingError('not_found');
    }
    return series;
  }

  function bookSeries({ roomId, title, start, minutes, rule }) {
    if (!Object.hasOwn(rooms, roomId)) throw new BookingError('unknown_room');
    if (!(minutes >= 1)) throw new BookingError('invalid_rule');
    const series = {
      id: `s${next}`, roomId, title, minutes, dates: expand(rule, start),
      cancelled: new Set(), moves: new Map(),
    };
    refuseConflicts(roomId, occurrencesOf(series));
    all.set(series.id, series);
    next += 1;
    return { id: series.id };
  }

  function cancelOccurrence(seriesId, occurrence) {
    find(seriesId, occurrence).cancelled.add(occurrence);
  }

  function moveOccurrence(seriesId, occurrence, { start, minutes }) {
    const series = find(seriesId, occurrence);
    const current = series.moves.get(occurrence);
    const move = {
      start: start ?? current?.start ?? occurrence,
      minutes: minutes ?? current?.minutes ?? series.minutes,
    };
    if (!(move.minutes >= 1)) throw new BookingError('invalid_rule');
    const from = toInstant(move.start, rooms[series.roomId]);
    refuseConflicts(series.roomId, [{ start: from, end: from + move.minutes * 60_000 }],
      (t) => t.seriesId === seriesId && t.occurrence === occurrence);
    series.moves.set(occurrence, move);
  }

  function changeFollowing(seriesId, occurrence, { start, minutes, title }) {
    const old = find(seriesId, occurrence, { allowCancelled: true });
    const at = old.dates.indexOf(occurrence);
    const time = start ?? occurrence.slice(11);
    const rename = (d) => `${d.slice(0, 10)}T${time}`;
    const tail = old.dates.slice(at);
    const series = {
      id: `s${next}`, roomId: old.roomId, title: title ?? old.title,
      minutes: minutes ?? old.minutes, dates: tail.map(rename),
      cancelled: new Set(tail.filter((d) => old.cancelled.has(d)).map(rename)),
      moves: new Map(),
    };
    if (!(series.minutes >= 1)) throw new BookingError('invalid_rule');
    refuseConflicts(old.roomId, occurrencesOf(series),
      (t) => t.seriesId === seriesId && tail.includes(t.occurrence));
    old.dates = old.dates.slice(0, at);
    all.set(series.id, series);
    next += 1;
    return { id: series.id };
  }

  return {
    inRoom, refuseConflicts,
    api: { bookSeries, cancelOccurrence, moveOccurrence, changeFollowing },
  };
}

