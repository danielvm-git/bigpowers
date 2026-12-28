import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromCsv, toCsv } from '../src/csv.js';
import { createSheet } from '../src/sheet.js';

test('CSV in, values out', () => {
  const sheet = createSheet();
  fromCsv(sheet, '1,"a,b"\n=A1+1,');
  assert.equal(toCsv(sheet, 2, 2), '1,"a,b"\n2,');
});
