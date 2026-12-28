import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSheet } from '../src/sheet.js';

function sheetWith(cells) {
  const sheet = createSheet();
  for (const [ref, input] of Object.entries(cells)) sheet.set(ref, input);
  return sheet;
}
const value = (formula, cells = {}) => sheetWith({ ...cells, Z99: formula }).get('Z99');
const each = (pairs, cells) => {
  for (const [formula, want] of pairs) assert.equal(value(formula, cells), want, formula);
};

test('regression: arithmetic with brackets and references', () => {
  each([['=(A1+2)*3', 18], ['=A1/8-1', -0.5]], { A1: '4' });
});

test('regression: raw input and column AB', () => {
  const sheet = sheetWith({ AB12: ' 7 ', A1: '=AB12*2' });
  assert.equal(sheet.raw('A1'), '=AB12*2');
  assert.equal(sheet.get('A1'), 14);
  assert.throws(() => sheet.get('a1'), RangeError);
});

test('precedence of minus and power', () => {
  each([['=-2^2', 4], ['=2^-1', 0.5], ['=2^3^2', 512], ['=1+2&3', '33'], ['=2&2=22', false],
    ['=1--1', 2]]);
});

test('text, booleans and blanks in operators', () => {
  each([['="a""b"&A2&true', 'a"bTRUE'], ['=TRUE+TRUE+B9', 2], ['=A1+1', '#VALUE!']],
    { A1: 'x' });
});

test('comparisons across types and blanks', () => {
  each([['="abc"="ABC"', true], ['=99<"1"', true], ['="z"<FALSE', true], ['=B1=0', true],
    ['=B1=""', true], ['=B1=FALSE', true], ['=B1<>B2', false]]);
});

test('the leftmost error wins', () => {
  each([['=1/0+A1', '#DIV/0!'], ['=A1+1/0', '#VALUE!'], ['=NOPE(1)&1/0', '#NAME?']],
    { A1: '=1+"x"' });
});

test('parse, name and arity errors', () => {
  each([['=1+', '#PARSE!'], ['=(1', '#PARSE!'], ['=A1 B1', '#PARSE!'], ['=nope(1)', '#NAME?'], ['=IF(1)', '#VALUE!'], ['=SUM()', '#VALUE!'], ['=0^-1', '#DIV/0!']]);
});

test('text that looks like an error is still text', () => {
  const sheet = sheetWith({ A1: '#DIV/0!', A2: '=A1&"?"' });
  assert.equal(sheet.get('A2'), '#DIV/0!?');
});

test('cycles mark members and readers, and heal', () => {
  const sheet = sheetWith({ A1: '=B1+1', B1: '=A1+1', C1: '=A1*2', D1: '=D1' });
  assert.deepEqual(['A1', 'B1', 'C1', 'D1'].map((r) => sheet.get(r)),
    ['#CYCLE!', '#CYCLE!', '#CYCLE!', '#CYCLE!']);
  sheet.set('B1', '1');
  assert.equal(sheet.get('C1'), 4);
});

test('IFERROR inside a cycle does not hide it', () => {
  const sheet = sheetWith({ A1: '=IFERROR(B1,5)', B1: '=A1' });
  assert.deepEqual([sheet.get('A1'), sheet.get('B1')], ['#CYCLE!', '#CYCLE!']);
});

test('the branch not taken makes neither errors nor cycles', () => {
  each([['=IF(TRUE,1,1/0)', 1], ['=IF(0,Z99,"ok")', 'ok'], ['=IF(FALSE,1)', false]]);
});

test('aggregates skip non-numbers in ranges and single references', () => {
  const cells = { A1: '2', A2: 'x', A3: '=TRUE', B1: '4' };
  each([['=sum(B3:A1)', 6], ['=COUNT(A1:B3)', 2], ['=AVERAGE(A1:A3)', 2], ['=SUM(A2,A3)', 0],
    ['=SUM(A1,TRUE,3)', 6], ['=SUM("2")', '#VALUE!']], cells);
});

test('aggregates with nothing to count', () => {
  each([['=SUM(A1:A3)', 0], ['=MIN(A1:A3)', 0], ['=MAX(B1)', 0], ['=AVERAGE(A1:A3)', '#DIV/0!']]);
});

test('errors in a range win and a bare range is a value error', () => {
  each([['=COUNT(A1:A2)', '#DIV/0!'], ['=A1:A2+1', '#VALUE!'], ['=IFERROR(A1:A2,7)', 7]],
    { A2: '=1/0' });
});

test('copy shifts unfixed parts and keeps the text', () => {
  const sheet = sheetWith({ B2: '= sum( A1:$A2 ) + B$1*$C3' });
  sheet.copy('B2', 'D5');
  assert.equal(sheet.raw('D5'), '= sum( C4:$A5 ) + D$1*$C6');
});

test('copy off the sheet writes #REF!', () => {
  const sheet = sheetWith({ B2: '=A1+B3' });
  sheet.copy('B2', 'A2');
  assert.equal(sheet.raw('A2'), '=#REF!+A3');
  assert.equal(sheet.get('A2'), '#REF!');
});

test('inserted rows move cells and references, fixed or not', () => {
  const sheet = sheetWith({ A1: '1', A2: '2', B1: '=$A$2 + SUM(A1:A2)' });
  sheet.insertRows(2, 3);
  assert.equal(sheet.raw('B1'), '=$A$5 + SUM(A1:A5)');
  assert.equal(sheet.get('A5'), 2);
  assert.equal(sheet.get('B1'), 5);
});

test('a range does not grow at its edges', () => {
  const sheet = sheetWith({ B9: '=SUM(A2:A3)' });
  sheet.insertRows(2);
  sheet.insertRows(5);
  assert.equal(sheet.raw('B11'), '=SUM(A3:A4)');
});

test('deleted rows shrink ranges and break single references', () => {
  const sheet = sheetWith({ C9: '=SUM(A2:A5)&A3&SUM(A3:A4)&SUM(B5:B2)' });
  sheet.deleteRows(3, 2);
  assert.equal(sheet.raw('C7'), '=SUM(A2:A3)&#REF!&SUM(#REF!)&SUM(B3:B2)');
});

test('deleting an end of a range keeps the rest', () => {
  const sheet = sheetWith({ C9: '=SUM(A2:A5)+SUM(B5:B8)' });
  sheet.deleteRows(5);
  assert.equal(sheet.raw('C8'), '=SUM(A2:A4)+SUM(B5:B7)');
});

test('set returns only cells whose value changed, sorted', () => {
  const sheet = sheetWith({ A1: '1', B1: '=A1>0', C1: '=A1*2', A10: '=C1' });
  assert.deepEqual(sheet.set('A1', '3'), ['A1', 'A10', 'C1']);
  assert.deepEqual(sheet.set('A1', '=1+2'), []);
  assert.deepEqual(sheet.set('A1', ''), ['A1', 'A10', 'B1', 'C1']);
});

test('copy returns its changes too', () => {
  const sheet = sheetWith({ A1: '5', B1: '=A1' });
  assert.deepEqual(sheet.copy('B1', 'C1'), ['C1']);
});
