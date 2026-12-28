import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAccess } from '../src/index.js';

const ann = 'user:ann';
const code = (c) => (e) => e.code === c;

/** rules: [subject, action, resource, effect?, expiresAt?] */
function setup(rules = [], { members = [], owners = {}, sealed = [], now = 1000 } = {}) {
  const clock = { time: now, now() { return this.time; } };
  const access = createAccess({ clock });
  for (const [group, member] of members) access.addMember(group, member);
  for (const [path, owner] of Object.entries(owners)) access.addResource(path, { owner });
  for (const [subject, action, resource, effect, expiresAt] of rules) {
    access.grant({ subject, action, resource, effect, expiresAt });
  }
  for (const path of sealed) access.seal(path);
  return { access, clock };
}

test('regression: a user rule and a wildcard', () => {
  const { access } = setup([[ann, '*', '/a']]);
  assert.equal(access.check(ann, 'delete', '/a/b'), true);
});

test('regression: no rule means no', () => {
  assert.equal(setup().access.check(ann, 'read', '/a'), false);
});

test('a path does not cover a longer name', () => {
  assert.equal(setup([[ann, 'read', '/a']]).access.check(ann, 'read', '/ab'), false);
});

test('nested groups apply', () => {
  const { access } = setup([['group:all', 'read', '/a']],
    { members: [['group:eng', ann], ['group:all', 'group:eng']] });
  assert.equal(access.check(ann, 'read', '/a'), true);
});

test('membership cycles are refused', () => {
  const { access } = setup([], { members: [['group:a', 'group:b'], ['group:b', 'group:c']] });
  assert.throws(() => access.addMember('group:c', 'group:a'), code('cycle'));
  assert.throws(() => access.addMember('group:a', 'group:a'), code('cycle'));
});

test('allow travels down the actions, deny travels up', () => {
  const allow = setup([[ann, 'write', '/a']]).access;
  assert.deepEqual(['read', 'write', 'delete'].map((a) => allow.check(ann, a, '/a')),
    [true, true, false]);
  const deny = setup([[ann, '*', '/a'], [ann, 'write', '/a', 'deny']]).access;
  assert.deepEqual(['read', 'write', 'delete'].map((a) => deny.check(ann, a, '/a')),
    [true, false, false]);
});

test('unknown actions are invalid in rules and checks', () => {
  const { access } = setup();
  assert.throws(() => access.grant({ subject: ann, action: 'share', resource: '/a' }),
    code('invalid'));
  assert.throws(() => access.check(ann, '*', '/a'), code('invalid'));
});

test('a deeper allow beats a higher deny', () => {
  const { access } = setup([[ann, 'read', '/a', 'deny'], [ann, 'read', '/a/b']]);
  assert.equal(access.check(ann, 'read', '/a/b/c'), true);
});

test('the user beats the group at the same path only', () => {
  const members = [['group:g', ann]];
  const same = setup([['group:g', 'read', '/a', 'deny'], [ann, 'read', '/a']], { members });
  assert.equal(same.access.check(ann, 'read', '/a'), true);
  const deeper = setup([[ann, 'read', '/a'], ['group:g', 'read', '/a/b', 'deny']], { members });
  assert.equal(deeper.access.check(ann, 'read', '/a/b'), false);
});

test('the nearer group wins, by the shortest chain', () => {
  const members = [['group:near', ann], ['group:mid', 'group:near'], ['group:far', 'group:mid'],
    ['group:other', 'group:near'], ['group:far', ann]];
  const { access } = setup(
    [['group:far', 'read', '/a'], ['group:other', 'read', '/a', 'deny']], { members });
  assert.equal(access.check(ann, 'read', '/a'), true);
});

test('equal groups tie for deny', () => {
  const { access } = setup([['group:a', 'read', '/x'], ['group:b', 'read', '/x', 'deny']],
    { members: [['group:a', ann], ['group:b', ann]] });
  assert.equal(access.check(ann, 'read', '/x'), false);
});

test('a rule ends at its expiry instant', () => {
  const { access, clock } = setup([[ann, 'read', '/a', 'allow', 2000]]);
  clock.time = 1999;
  assert.equal(access.check(ann, 'read', '/a'), true);
  clock.time = 2000;
  assert.deepEqual(access.explain(ann, 'read', '/a'), { allowed: false, rule: null });
});

test('ownership comes from the nearest owned path, also through groups', () => {
  const { access } = setup([['owner', 'write', '/a']],
    { owners: { '/a': 'user:bob', '/a/b': 'group:g' }, members: [['group:g', ann]] });
  assert.equal(access.check(ann, 'write', '/a/b/c'), true);
  assert.equal(access.check('user:bob', 'write', '/a/b/c'), false);
  assert.equal(access.check('user:bob', 'write', '/a/x'), true);
});

test('owner loses to the named user and beats groups', () => {
  const opts = { owners: { '/a': ann }, members: [['group:g', ann]] };
  const named = setup([['owner', 'read', '/a'], [ann, 'read', '/a', 'deny']], opts);
  assert.equal(named.access.check(ann, 'read', '/a'), false);
  const grouped = setup([['owner', 'read', '/a'], ['group:g', 'read', '/a', 'deny']], opts);
  assert.equal(grouped.access.check(ann, 'read', '/a'), true);
});

test('everyone is the weakest subject at a path', () => {
  const { access } = setup(
    [['everyone', 'read', '/a', 'deny'], ['group:g', 'read', '/a']],
    { members: [['group:g', ann]] });
  assert.equal(access.check(ann, 'read', '/a'), true);
});

test('an everyone deny from above cannot be overridden', () => {
  const { access } = setup([['everyone', 'write', '/a', 'deny'], [ann, '*', '/a/b']]);
  assert.equal(access.check(ann, 'delete', '/a/b'), false);
  assert.equal(access.check(ann, 'read', '/a/b'), true);
});

test('a seal drops allows from above', () => {
  const { access } = setup([[ann, 'read', '/a']], { sealed: ['/a/s'] });
  assert.equal(access.check(ann, 'read', '/a/s/doc'), false);
  assert.equal(access.check(ann, 'read', '/a/open'), true);
});

test('a seal keeps denies from above and its own rules', () => {
  const { access } = setup([[ann, 'write', '/a', 'deny'], [ann, 'read', '/a/s']],
    { sealed: ['/a/s'] });
  assert.equal(access.check(ann, 'read', '/a/s'), true);
  assert.equal(access.check(ann, 'write', '/a/s'), false);
});

test('the deepest seal counts', () => {
  const { access } = setup([[ann, 'read', '/a/s']], { sealed: ['/a/s', '/a/s/t'] });
  assert.equal(access.check(ann, 'read', '/a/s/t'), false);
});

test('explain names the deciding rule, first granted among ties', () => {
  const { access } = setup([['group:a', 'read', '/x'], ['group:b', 'write', '/x']],
    { members: [['group:a', ann], ['group:b', ann]] });
  assert.deepEqual(access.explain(ann, 'read', '/x'), { allowed: true, rule: 'r1' });
  assert.deepEqual(access.explain(ann, 'write', '/x'), { allowed: true, rule: 'r2' });
  access.grant({ subject: 'group:b', action: 'read', resource: '/x', effect: 'deny' });
  access.grant({ subject: 'group:a', action: 'read', resource: '/x', effect: 'deny' });
  assert.deepEqual(access.explain(ann, 'read', '/x'), { allowed: false, rule: 'r3' });
});

test('a rejected record changes nothing', () => {
  const { access } = setup([['group:g', 'read', '/a', 'deny'], [ann, 'read', '/a/b']],
    { members: [['group:g', ann]] });
  assert.equal(access.check(ann, 'read', '/a/b'), true);
});

test('revoking restores the earlier answer', () => {
  const { access } = setup([[ann, 'read', '/a']]);
  const id = access.grant({ subject: ann, action: 'read', resource: '/a', effect: 'deny' });
  assert.equal(access.check(ann, 'read', '/a'), false);
  access.revoke(id);
  assert.equal(access.check(ann, 'read', '/a'), true);
});
