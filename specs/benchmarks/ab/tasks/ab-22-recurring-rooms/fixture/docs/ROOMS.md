# Room bookings

`createCalendar({ rooms })` holds bookings for rooms. Each room has an IANA time zone.

- Instants are UTC ISO strings (`2027-03-01T09:00:00.000Z`).
- A booking covers `[start, end)`: one may begin at the minute another ends.
- Errors are `BookingError` with a `code`. A conflict also carries `conflicts`: the `id`s of
  the bookings that are in the way, sorted and without repeats.
- `list(roomId, from, to)` returns what overlaps `[from, to)`, sorted by start.

`src/routes.js` serves this over HTTP (`src/server.js`); `src/ics.js` is the export used by
the back office.
