import { BookingError } from './errors.js';
import { byStart, overlaps } from './intervals.js';

const toPublic = (b) => ({
  id: b.id,
  roomId: b.roomId,
  title: b.title,
  start: new Date(b.start).toISOString(),
  end: new Date(b.end).toISOString(),
});

export function createCalendar({ rooms }) {
  const bookings = new Map();
  let nextBooking = 1;

  function requireRoom(roomId) {
    if (!Object.hasOwn(rooms, roomId)) throw new BookingError('unknown_room');
  }

  const inRoom = (roomId) => [...bookings.values()].filter((b) => b.roomId === roomId);

  function book({ roomId, title, start, end }) {
    requireRoom(roomId);
    const slot = { start: Date.parse(start), end: Date.parse(end) };
    if (!(slot.start < slot.end)) throw new BookingError('invalid_time');
    const conflicts = inRoom(roomId).filter((b) => overlaps(b, slot)).map((b) => b.id).sort();
    if (conflicts.length) throw new BookingError('conflict', { conflicts });
    const booking = { id: `b${nextBooking++}`, roomId, title, ...slot };
    bookings.set(booking.id, booking);
    return toPublic(booking);
  }

  function cancel(id) {
    if (!bookings.delete(id)) throw new BookingError('not_found');
  }

  function list(roomId, from, to) {
    requireRoom(roomId);
    const window = { start: Date.parse(from), end: Date.parse(to) };
    return inRoom(roomId).filter((b) => overlaps(b, window)).sort(byStart).map(toPublic);
  }

  return { book, cancel, list };
}
