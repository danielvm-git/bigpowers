import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAccess } from '../src/index.js';

test('a group rule covers the path below', () => {
  const access = createAccess();
  access.addMember('group:eng', 'user:ann');
  access.grant({ subject: 'group:eng', action: 'read', resource: '/acme' });
  assert.equal(access.check('user:ann', 'read', '/acme/docs'), true);
  assert.equal(access.check('user:bob', 'read', '/acme/docs'), false);
});

test('a revoked rule is gone', () => {
  const access = createAccess();
  const id = access.grant({ subject: 'user:ann', action: '*', resource: '/acme' });
  access.revoke(id);
  assert.equal(access.check('user:ann', 'read', '/acme'), false);
});
