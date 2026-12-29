import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAccess } from '../src/index.js';
import { importPolicy } from '../src/import-policy.js';

test('a policy file adds members and rules', () => {
  const access = createAccess();
  const ids = importPolicy(access, '# team\nmember group:eng user:ann\nallow group:eng read /a\n');
  assert.deepEqual(ids, ['r1']);
  assert.equal(access.check('user:ann', 'read', '/a/b'), true);
});

test('a bad line is reported with its number', () => {
  assert.throws(() => importPolicy(createAccess(), 'allow x'), /line 1/);
});
