# Request from accounting

Paperwork arrives late and is often wrong. We need to enter it when it arrives and still get the
right figures, and to see what we reported before the correction came in.

## Order of events

1. Movements may be entered in any date order. Figures always follow the dates: stock is taken in
   the order of movement date, and movements of one date in the order they were first entered.
   FIFO age is that same order.
2. No entry, change or removal may leave any SKU short at any point in that order. Such a call
   throws `shortage`, with `movementId` naming the first movement that could not be served, and
   changes nothing. For a new issue that cannot be served, `movementId` is `null`.

## Corrections

3. `amend(id, changes)` changes `qty`, `unitCents` (receipts only) or `date`. A movement keeps its
   id and its place among movements of its new date (by first entry).
4. `remove(id)` voids a movement. A removed or unknown id is `not_found`.
5. `count({ sku, qty, date })` records a stock take (qty zero or more): at the end of that date,
   after all its other movements, stock is exactly `qty`. Missing stock leaves like an issue.
   Extra stock comes in at the unit cost of the newest receipt dated on or before the count
   (by the order in point 1), or 0 if there is none. A count stays true when earlier paperwork
   changes: only the difference it books moves. Several counts on one date: the last entered
   wins. A count can be amended (`qty`, `date`) and removed.

## Looking back

6. Every call that succeeds in changing something is one revision, numbered from 1. `revision()`
   returns the latest (0 at the start). A failed call is not one, and neither is an `amend` that
   changes no value.
7. `onHand`, `valueCents`, `issueCostCents` and `history` take an optional last argument
   `{ date, revision }`: `date` counts movements up to and including that day; `revision` answers
   as the books stood after that revision. Each may be given alone.
8. `history(sku)` lists what counts, in processing order:
   `{ id, kind, date, qty, balance }`. `kind` is `receipt`, `issue` or `count`. For a count, `qty`
   is the difference it booked (may be negative or 0).
9. `issueCostCents(id)` is the FIFO cost of an issue, or of the stock a count took out (0 when it
   took none). For an id that is not an issue or a count in the view asked for, `not_found`.
