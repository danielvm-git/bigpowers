#!/usr/bin/env node
// story: BUG-2026-12-08-tier1-scripts-need-python
// Behaviour pins for scripts/lib/bp-yaml.js, the Node replacement for
// yaml-tools.py and the inline python YAML/JSON snippets in consumer scripts.
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const CLI = path.join(__dirname, 'lib', 'bp-yaml.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-yaml-'));

function bp(args, input) {
  const r = spawnSync(process.execPath, [CLI, ...args], { input, encoding: 'utf8' });
  return { code: r.status, out: r.stdout.replace(/\n$/, ''), err: r.stderr };
}

try {
  const state = path.join(tmp, 'state.yaml');
  fs.writeFileSync(state, 'active_flow: null\nrelease:\n  version: 1.2.0\n  epics: [e01, e02]\nname: demo\n');

  // get / has
  assert.deepStrictEqual(bp(['get', state, 'release.version']), { code: 0, out: '1.2.0', err: '' });
  assert.strictEqual(bp(['get', state, 'release.epics']).out, '["e01","e02"]', 'arrays print as JSON');
  assert.strictEqual(bp(['get', state, 'active_flow']).out, 'null', 'null prints as null');
  assert.strictEqual(bp(['get', state, 'nope.key']).code, 1, 'missing key exits 1');
  assert.strictEqual(bp(['has', state, 'name']).code, 0);
  assert.strictEqual(bp(['has', state, 'absent']).code, 1);

  // set: coercion matches yaml-tools.py, nested keys are created, order is kept
  for (const [raw, expected] of [['true', true], ['FALSE', false], ['42', 42], ['-3', -3], ['1.5', 1.5], ['"quoted"', 'quoted'], ['2.0.0', '2.0.0'], ['feat/x', 'feat/x'], ['null', null], ['~', null], ['None', 'None']]) {
    assert.strictEqual(bp(['set', state, 'probe.value', raw]).code, 0);
    assert.strictEqual(bp(['json', state]).code, 0);
    assert.deepStrictEqual(JSON.parse(bp(['json', state]).out).probe.value, expected, `coerce ${raw}`);
  }
  assert.ok(fs.readFileSync(state, 'utf8').startsWith('active_flow: null\nrelease:'), 'key order preserved');
  assert.deepStrictEqual(fs.readdirSync(tmp).filter((f) => f.endsWith('.tmp')), [], 'no temp file left behind');

  // set takes several key/value pairs in one write; an odd pair count is a usage error
  assert.strictEqual(bp(['set', state, 'm.calls', '2', 'm.total', '30', 'm.tag', 'v1']).code, 0);
  assert.deepStrictEqual(JSON.parse(bp(['json', state]).out).m, { calls: 2, total: 30, tag: 'v1' });
  assert.strictEqual(bp(['set', state, 'm.calls', '2', 'm.total']).code, 2, 'dangling key exits 2');
  bp(['delete', state, 'm']);

  // timestamps stay strings and are not rewritten on a round trip
  const stamped = path.join(tmp, 'stamped.yaml');
  fs.writeFileSync(stamped, "at: 2026-07-26T19:03:50Z\nkept: '2026-08-07T11:24:34Z'\n");
  assert.strictEqual(bp(['get', stamped, 'at']).out, '2026-07-26T19:03:50Z', 'read as a string, not a Date');
  bp(['set', stamped, 'count', '1']);
  // written quoted, so YAML 1.1 readers (PyYAML) also read a string, never a datetime
  assert.strictEqual(fs.readFileSync(stamped, 'utf8'), "at: '2026-07-26T19:03:50Z'\nkept: '2026-08-07T11:24:34Z'\ncount: 1\n");

  // set on a missing file creates it
  const fresh = path.join(tmp, 'fresh.yaml');
  assert.strictEqual(bp(['set', fresh, 'a.b', 'c']).code, 0);
  assert.strictEqual(bp(['get', fresh, 'a.b']).out, 'c');

  // delete / rename
  assert.strictEqual(bp(['rename', state, 'name', 'project.name']).code, 0);
  assert.strictEqual(bp(['get', state, 'project.name']).out, 'demo');
  assert.strictEqual(bp(['has', state, 'name']).code, 1);
  assert.strictEqual(bp(['rename', state, 'ghost', 'x']).code, 1, 'renaming a missing key fails');
  assert.strictEqual(bp(['delete', state, 'ghost.deep.key']).code, 0, 'deleting a missing key is a no-op');
  assert.strictEqual(bp(['has', state, 'ghost']).code, 1, 'delete does not create parent maps');
  assert.strictEqual(bp(['delete', state, 'probe']).code, 0);
  assert.strictEqual(bp(['has', state, 'probe']).code, 1);

  // JSON files read and write as JSON
  const pkg = path.join(tmp, 'package.json');
  fs.writeFileSync(pkg, '{"version":"3.1.0","dependencies":{"a":"1"}}');
  assert.strictEqual(bp(['get', pkg, 'version']).out, '3.1.0');
  bp(['set', pkg, 'version', '3.2.0']);
  assert.strictEqual(JSON.parse(fs.readFileSync(pkg, 'utf8')).version, '3.2.0');

  // frontmatter
  const md = path.join(tmp, 'bundle.md');
  fs.writeFileSync(md, '---\nid: m1\ntransforms:\n  - action: move\n---\n# body\n');
  assert.deepStrictEqual(JSON.parse(bp(['frontmatter', md]).out), { id: 'm1', transforms: [{ action: 'move' }] });
  fs.writeFileSync(md, '# no front matter\n');
  assert.strictEqual(bp(['frontmatter', md]).out, '{}');

  // parse: names the broken file
  const bad = path.join(tmp, 'bad.yaml');
  fs.writeFileSync(bad, 'a: [unclosed\n');
  const parsed = bp(['parse', state, bad]);
  assert.strictEqual(parsed.code, 1);
  assert.match(parsed.err, /bad\.yaml: PARSE ERROR/);
  assert.strictEqual(bp(['parse', state]).code, 0);

  // validate: same required keys as yaml-tools.py validate
  const specs = path.join(tmp, 'specs');
  fs.mkdirSync(specs);
  fs.writeFileSync(path.join(specs, 'state.yaml'), 'active_flow: null\n');
  fs.writeFileSync(path.join(specs, 'release-plan.yaml'), 'release:\n  version: 1.0.0\nepics: []\n');
  fs.writeFileSync(path.join(specs, 'execution-status.yaml'), 'development_status: {}\n');
  assert.deepStrictEqual(bp(['validate', specs]), { code: 0, out: 'OK', err: '' });
  fs.writeFileSync(path.join(specs, 'execution-status.yaml'), 'other: 1\n');
  const invalid = bp(['validate', specs]);
  assert.strictEqual(invalid.code, 1);
  assert.match(invalid.err, /missing key 'development_status'/);

  // stdin commands
  const mig = '{"id":"m2","transforms":[{"action":"a"},{"action":"b"}],"meta":{"n":3},"empty":""}';
  assert.strictEqual(bp(['field', 'id', 'meta.n', 'absent', 'transforms'], mig).out, 'm2\n3\n\n[{"action":"a"},{"action":"b"}]');
  assert.strictEqual(bp(['len'], '[1,2,3]').out, '3');
  assert.strictEqual(bp(['len'], '{"a":1}').out, '1');
  assert.strictEqual(bp(['lines'], '[{"a":1},{"b":2}]').out, '{"a":1}\n{"b":2}');
  assert.strictEqual(bp(['field', 'x'], 'not json').code, 1);

  // usage errors
  assert.strictEqual(bp(['get', state]).code, 2, 'too few arguments exits 2');
  assert.strictEqual(bp(['bogus']).code, 2, 'unknown command exits 2');

  console.log('test-bp-yaml: ALL PASS');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
