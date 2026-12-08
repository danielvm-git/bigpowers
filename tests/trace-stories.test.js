// story: e38s01
// story: BUG-2026-12-08-tier1-scripts-need-python
'use strict';
/*
 * Regression tests for the traceability gate (scripts/lib/trace-stories.js).
 * Run: node --test tests/trace-stories.test.js
 *
 * The gate used to read story status from `development_status:` (phase metadata)
 * instead of `stories:`, so every story resolved to "backlog", `--strict` skipped
 * all of them as unimplemented, and the gate passed while verifying nothing. Each
 * test builds a throw-away fixture repo and drives the real engine.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ENGINE = path.join(__dirname, '..', 'scripts', 'lib', 'trace-stories.js');

const RELEASE_PLAN = `release:
  version: '9.9.9'
epics:
  - id: 'e01'
    title: 'Fixture epic'
    wsjf: 10
    bcps: 3
    capsule_dir: 'epics/e01-fixture'
    status: 'done'
`;
const RELEASE_PLAN_NO_CAPSULE = `release:
  version: '9.9.9'
epics:
  - id: 'e01'
    title: 'Fixture epic with no capsule'
    wsjf: 10
    bcps: 3
    status: 'proposed'
`;
const execStatus = (status) => `development_status:
  current_iteration: 1
  phase: 'build'
  audit_passed: true
stories:
  e01s01:
    status: '${status}'
  e01s02:
    status: '${status}'
`;
const EPIC = `id: 'e01'
title: 'Fixture epic'
stories:
  - id: 'e01s01'
    title: 'Tagged behaviour'
    bcp: 2
  - id: 'e01s02'
    title: 'Untagged behaviour'
    bcp: 1
`;

/** A fixture repo with one epic capsule and two stories. */
function fixture({ status = 'done', archived = false, releasePlan = RELEASE_PLAN, capsule = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-'));
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.appendFileSync(path.join(root, rel), text);
  };
  write('specs/release-plan.yaml', releasePlan);
  write('specs/execution-status.yaml', execStatus(status));
  if (capsule) write(archived ? 'specs/epics/archive/e01-fixture/epic.yaml' : 'specs/epics/e01-fixture/epic.yaml', EPIC);
  return {
    root,
    tag: (sid, rel = 'src/demo.ts') => write(rel, `// story: ${sid}\n`),
    trace: () => fs.readFileSync(path.join(root, 'TRACE.md'), 'utf8'),
    run: (strict = true) => spawnSync(process.execPath, [ENGINE, root, path.join(root, 'matrix.json'),
      path.join(root, 'TRACE.md'), path.join(root, 'wiki'), strict ? '1' : '0', ''], { encoding: 'utf8' }),
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

function withFixture(options, body) {
  return () => {
    const fx = fixture(options);
    try { body(fx); } finally { fx.cleanup(); }
  };
}

test('strict fails on a done story with no code links', withFixture({}, (fx) => {
  fx.tag('e01s01'); // e01s02 stays dark, and it is done
  const r = fx.run();
  assert.strictEqual(r.status, 2, r.stderr);
  assert.match(r.stderr, /e01s02/);
}));

test('development_status metadata does not shadow story status', withFixture({}, (fx) => {
  fx.tag('e01s01');
  assert.notStrictEqual(fx.run().status, 0);
}));

test('an archived capsule still counts its stories', withFixture({ archived: true }, (fx) => {
  fx.tag('e01s01');
  fx.tag('e01s02');
  const r = fx.run();
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(fx.trace(), /\*\*Total stories:\*\* 2/);
}));

test('a missing capsule fails strict instead of passing vacuously', withFixture({ capsule: false }, (fx) => {
  fs.mkdirSync(path.join(fx.root, 'specs/epics/e01-fixture'), { recursive: true });
  const r = fx.run();
  assert.strictEqual(r.status, 2, r.stdout);
  assert.match(r.stderr, /e01/);
}));

test('strict passes while every story is still unimplemented', withFixture({ status: 'backlog' }, (fx) => {
  const r = fx.run();
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(fs.statSync(path.join(fx.root, 'matrix.json')).isFile());
}));

test('a zero-story matrix fails strict (G-10)', withFixture({ releasePlan: RELEASE_PLAN_NO_CAPSULE, capsule: false }, (fx) => {
  const r = fx.run();
  assert.strictEqual(r.status, 2, r.stdout);
  assert.match(r.stderr, /0 stories/);
}));

test('strict passes when every done story is linked', withFixture({}, (fx) => {
  fx.tag('e01s01');
  fx.tag('e01s02', 'src/other.ts');
  const r = fx.run();
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(fx.trace(), /\*\*Total stories:\*\* 2/);
  assert.match(fx.trace(), /\*\*Dark stories:\*\* 0/);
}));

test('wsjf keeps Python float formatting and output escapes non-ASCII', withFixture({}, (fx) => {
  fx.tag('e01s01');
  fx.tag('e01s02', 'src/other.ts');
  fx.run();
  const json = fs.readFileSync(path.join(fx.root, 'matrix.json'), 'utf8');
  assert.match(json, /"wsjf": 10\.0,/);
  assert.match(fs.readFileSync(path.join(fx.root, 'wiki', 'index.md'), 'utf8'), /Codebase Wiki — Story/);
}));
