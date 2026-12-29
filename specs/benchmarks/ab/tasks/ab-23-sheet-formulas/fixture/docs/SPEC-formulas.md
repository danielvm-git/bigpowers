# Spec: a fuller formula language

## Expressions

1. From loosest to tightest: comparisons (`=`, `<>`, `<`, `<=`, `>`, `>=`), `&` (joins text),
   `+ -`, `* /`, `^` (right-associative), unary `-`. So `=-2^2` is 4 and `=2^-1` is 0.5.
2. Literals: numbers, `"text"` (a quote is written `""`), `TRUE`, `FALSE`. Function names and
   booleans may be typed in any case; references may not.
3. In arithmetic an empty cell is 0 and `TRUE`/`FALSE` are 1/0. Text is `#VALUE!`, even text
   that looks like a number. In `&` an empty cell is `""`, booleans are `TRUE`/`FALSE`.
4. Comparisons give a boolean. Numbers sort before text, text before booleans. Text compares
   without case. An empty cell equals `0`, `""` and `FALSE`.

## Errors

5. Error values are the strings `#DIV/0!`, `#VALUE!`, `#REF!`, `#NAME?`, `#CYCLE!`, `#PARSE!`.
6. An error in an operand or argument becomes the result. With several, the leftmost wins.
7. A formula that cannot be parsed is `#PARSE!`. An unknown function is `#NAME?`. A wrong number
   of arguments is `#VALUE!`. A result that is not a finite number is `#DIV/0!`.
8. Every cell on a cycle is `#CYCLE!`. A cell that only reads from a cycle gets the error too.
   Breaking the cycle restores all values.

## Ranges and functions

9. `A1:B3` is allowed only as a function argument (elsewhere `#VALUE!`). Corners may be given in
   any order.
10. `SUM`, `AVERAGE`, `MIN`, `MAX`, `COUNT` take one or more arguments. From a range they use
    only numbers and ignore empty cells, text and booleans, but an error in a range wins. A single
    reference counts as a range of one cell. Other arguments follow rule 3.
11. With no numbers, `SUM`, `MIN`, `MAX` and `COUNT` give 0 and `AVERAGE` gives `#DIV/0!`.
12. `IF(condition, then, else)`: `else` may be left out and is then `FALSE`. Only the branch
    taken is evaluated, for errors and for cycles. The condition follows rule 3.
13. `IFERROR(value, fallback)`.

## Editing

14. `$` fixes a column or row: `$A1`, `A$1`, `$A$1`.
15. `copy(from, to)` writes the input of `from` into `to`, shifting every unfixed column and row
    by the distance. A reference that leaves the sheet becomes `#REF!` in the text.
16. `insertRows(at, n = 1)` inserts empty rows before row `at`. `deleteRows(at, n = 1)` removes
    rows. Cells move, and every reference in every formula follows its cell, fixed or not. A
    deleted single reference becomes `#REF!`. A range shrinks to what is left of it and becomes
    `#REF!` when nothing is left. A range grows when rows are inserted inside it, but not when
    they are inserted before its first row or after its last.
17. Rewritten formulas keep everything else as typed (spaces, case, brackets). `#REF!` typed or
    written into a formula is a literal for that error.

## Changes

18. `set` and `copy` return the sorted list of references (plain string sort) whose value is
    different after the call. A cell that was edited but has the same value is not listed.
