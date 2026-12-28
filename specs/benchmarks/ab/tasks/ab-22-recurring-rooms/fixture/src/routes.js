import { createApi } from './server.js';

export function roomsApi(calendar) {
  return createApi([
    ['POST', '/rooms/:room/bookings', ({ params, body }) =>
      calendar.book({ ...body, roomId: params.room })],
    ['GET', '/rooms/:room/bookings', ({ params, query }) =>
      calendar.list(params.room, query.from, query.to)],
    ['DELETE', '/bookings/:id', ({ params }) => calendar.cancel(params.id)],
  ]);
}
