# Billing

In-memory subscription billing. `createBilling({ taxRates })` returns the public API.

- Money is integer cents. Dates are `YYYY-MM-DD` strings, without time zones.
- A period is `[periodStart, periodEnd)`: the end date is the first day of the next period.
- The anchor day is the day of the month a subscription renews on. A month that is too short
  uses its last day, and the next month goes back to the anchor day.
- A trial is free. The first invoice is issued when it ends.
- `renewDue(date)` issues one invoice for each period that has started on or before `date`.

`src/routes.js` serves this over HTTP (`src/server.js`); `src/statement.js` is the export used by
the back office.
