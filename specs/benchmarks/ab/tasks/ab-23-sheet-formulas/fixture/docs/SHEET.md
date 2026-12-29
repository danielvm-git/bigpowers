# Sheet

`createSheet()` returns `set(ref, input)`, `get(ref)` and `raw(ref)`.

- A reference is one or more capital letters and a row number: `A1`, `AB12`.
- Input starting with `=` is a formula. Input that reads as a number is a number. Anything else
  is text. `set(ref, '')` empties the cell.
- `get` returns the value (`null` for an empty cell). `raw` returns the input as typed.

`src/routes.js` serves this over HTTP (`src/server.js`); `src/csv.js` is the export used by
the back office.
