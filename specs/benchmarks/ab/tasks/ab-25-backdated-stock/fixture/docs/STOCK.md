# Stock

`createStock()` keeps quantities and FIFO cost per SKU.

- `receive({ sku, qty, unitCents, date })` and `issue({ sku, qty, date })` return
  `{ id }` (`m1`, `m2`, …). Dates are `YYYY-MM-DD`; quantities are positive integers; a unit cost
  is a whole number of cents, zero or more. Bad input throws `StockError` with code `invalid`.
- Issues take the oldest stock first. An issue for more than there is throws `shortage`.
- `onHand(sku)`, `valueCents(sku)`, `issueCostCents(id)`, `history(sku)`.

`src/routes.js` serves this over HTTP (`src/server.js`); `src/valuation.js` is the export used by
the back office.
