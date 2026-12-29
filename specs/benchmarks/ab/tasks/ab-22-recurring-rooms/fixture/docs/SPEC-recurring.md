# Spec: recurring bookings

## Creating

`bookSeries({ roomId, title, start, minutes, rule })` returns `{ id }`. Series ids are `s1`, `s2`, …

1. `start` is wall-clock time in the room's zone, `YYYY-MM-DDTHH:MM`. Every occurrence starts at
   that wall-clock time, also after a daylight saving change. `minutes` is elapsed time.
2. A wall-clock time that does not exist (clocks jump forward) moves later by the length of the
   jump: 02:30 becomes 03:30. A time that happens twice means the first of the two.
3. `rule` is `{ freq, interval = 1, count, until, byDay, byMonthDay }`. `freq` is `daily`,
   `weekly` or `monthly`. Exactly one of `count` and `until` is given.
4. `until` is a local date, `YYYY-MM-DD`, and includes that day.
5. Weekly: `byDay` is a list such as `['MO','TH']`, by default the weekday of `start`. Weeks run
   Monday to Sunday, and `interval` counts weeks from the week of `start`. Days before `start`
   are not occurrences. `start` itself must fall on a listed day.
6. Monthly: `byMonthDay` is one number, by default the day of `start`, and must equal it.
   `-1` means the last day, and then `start` must be a last day. A month without that day has no
   occurrence.
7. `count` is the number of occurrences. Skipped months and days do not count.
8. A bad rule, `count` above 500 or a `minutes` below 1 is `invalid_rule`. Nothing is stored.

## Listing and conflicts

9. `list` returns occurrences as
   `{ id, seriesId, occurrence, roomId, title, start, end }`, where `id` is the series id,
   `occurrence` is the original wall-clock start, and `start`/`end` are UTC instants. Single
   bookings keep their current shape.
10. A new series that overlaps any booking or occurrence in its room is refused as a whole with
    `conflict`. `book` must also refuse to overlap an occurrence.

## Changing

`occurrence` names an occurrence by its original wall-clock start, also after it was moved.

11. `cancelOccurrence(seriesId, occurrence)`. It still counts towards `count`.
12. `moveOccurrence(seriesId, occurrence, { start, minutes })` changes one occurrence; a field left
    out keeps its current value. `start` is wall-clock time. The new time may overlap the place the
    occurrence leaves, and nothing else. On conflict nothing changes.
13. `changeFollowing(seriesId, occurrence, { start, minutes, title })` splits the series. The old
    series ends before `occurrence`. A new series (the next id) begins there, with the new values.
    A new `start` is a time of day, `HH:MM`; dates and pattern do not change. The new series has
    the occurrences the old one had left, so the total stays the same. Cancellations from
    `occurrence` on stay cancelled. Moves from `occurrence` on are dropped. If the new series
    conflicts, nothing changes and no id is used up. Splitting at the first occurrence leaves the
    old series empty. Returns `{ id }`.
14. An unknown series, or an `occurrence` that the series does not have or has cancelled, is
    `not_found`. For `changeFollowing` a cancelled occurrence is allowed.
