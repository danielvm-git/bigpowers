import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSheet } from '../src/sheet.js';

test('formulas follow their references', () => {
  const sheet = createSheet();
  sheet.set('A1', '4');
  sheet.set('A2', '=A1*(2+1)-B9');
  assert.equal(sheet.get('A2'), 12);
  sheet.set('A1', '5');
  assert.equal(sheet.get('A2'), 15);
});

test('text stays text and an empty cell is null', () => {
  const sheet = createSheet();
  sheet.set('A1', 'hello');
  assert.equal(sheet.get('A1'), 'hello');
  sheet.set('A1', '');
  assert.equal(sheet.get('A1'), null);
});
