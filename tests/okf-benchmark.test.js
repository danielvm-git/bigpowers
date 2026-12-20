// story: e54s02
// story: e39s04
// story: e45s01
// story: BUG-2026-12-09-run-benchmark-nameerror
'use strict';
// Unit tests for the maintainer scripts ported from Python: check-catalog-drift, okf-add-references,
// okf-index, run-benchmark, sync-bugs-registry and the py-compat helpers they share.
// Run: node --test tests/okf-benchmark.test.js   (golden gate okf-benchmark-unit)

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const lib = (f) => require(path.resolve(__dirname, '..', 'scripts', 'lib', f));
const drift = lib('check-catalog-drift.js');
const bench = lib('run-benchmark.js');
const index = lib('okf-index.js');
const bugs = lib('sync-bugs-registry.js');
const refs = require(path.resolve(__dirname, '..', 'scripts', 'okf-add-references.js'));
const { PyFloat, pyRound, pyDumpsCompact, pyRepr, writeTextAtomic } = lib('py-compat.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'okfb-'));
const skill = (root, name, text) => {
  fs.mkdirSync(path.join(root, name), { recursive: true });
  fs.writeFileSync(path.join(root, name, 'SKILL.md'), text);
};

test('py-compat: values Python prints', () => {
  assert.deepEqual([0.125, 0.135, 2.675, 0.5, 1.5].map((x, i) => pyRound(x, i < 3 ? 2 : 0)), [0.12, 0.14, 2.67, 0, 2]);
  assert.ok(Object.is(pyRound(-0.001, 2), -0));
  assert.equal(pyDumpsCompact({ a: new PyFloat(1), b: [new PyFloat(-0), 'é', null, 2], c: {} }), '{"a":1.0,"b":[-0.0,"\\u00e9",null,2],"c":{}}');
  assert.deepEqual([pyRepr("it's"), pyRepr('a'), pyRepr(null)], ['"it\'s"', "'a'", 'None']);
});

test('writeTextAtomic replaces the file, keeps its mode and leaves no temp file', () => {
  const dir = tmp();
  const file = path.join(dir, 'state.yaml');
  fs.writeFileSync(file, 'old', { mode: 0o640 });
  writeTextAtomic(file, 'new');
  assert.equal(fs.readFileSync(file, 'utf8'), 'new');
  assert.equal(fs.statSync(file).mode & 0o777, 0o640);
  assert.deepEqual(fs.readdirSync(dir), ['state.yaml']);
});

test('check-catalog-drift', () => {
  const root = tmp();
  skill(root, 'a', '---\nname: a\nphase: utility\neffort: ultra\nmodel: "x"\n---\n');
  skill(root, 'b', '---\nname: b\nphase: utility\n---\nfreeze-exception\n');
  skill(root, 'c', '---\nname: c\n---\n');
  const live = drift.liveCatalog(root);
  assert.deepEqual(drift.parseLive(path.join(root, 'a', 'SKILL.md')), { phase: 'utility', effort: 'ultra', model: '"x"' });
  const base = { skills: [
    { name: 'a', phase: 'utility', effort: 'standard', model: 'null' },
    { name: 'b', phase: 'core', effort: 'standard', model: null },
    { name: 'gone', phase: 'utility' },
  ] };
  assert.deepEqual(drift.driftWarnings(base, live), [
    "WARNING: structural change — 'a' field 'effort' changed from 'standard' to 'ultra'",
    "WARNING: structural change — 'a' field 'model' changed from None to '\"x\"'",
    "WARNING: addition — new skill 'c' not in frozen baseline",
    "WARNING: removal — skill 'gone' present in baseline but missing from live catalog",
  ]); // b changed too, but its freeze-exception marker silences it
});

test('okf-add-references: graph edges first, then description mentions in sorted order, no duplicates', () => {
  const graph = { nodes: [{ id: 'a' }, { id: 'b' }, { name: 'c' }], edges: [
    { from: 'a', to: 'c', relationType: 'depends_on' }, { source: 'a', target: 'b' }, { from: 'a', to: 'zzz' }, { from: 'a', to: 'c', relationType: 'depends_on' },
  ] };
  const map = refs.graphReferences(graph);
  assert.deepEqual(map.get('a'), [{ concept: 'c', type: 'depends_on' }, { concept: 'b', type: 'references' }, { concept: 'c', type: 'depends_on' }]);
  const page = 'description: "uses delta and beta and a"\nreferences: []\n';
  const out = refs.pageReferences('a', page, map, ['a', 'alpha', 'beta', 'delta']);
  assert.deepEqual(out.map((r) => r.concept), ['c', 'b', 'beta', 'delta']);
  assert.deepEqual(refs.pageReferences('x', 'description: "none"', map, ['x']), []);
});

test('okf-add-references: rewrites the files, with a skills-wiki fallback', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'a.md'), 'description: "see b"\nreferences: []\n');
  fs.writeFileSync(path.join(dir, 'b.md'), 'description: "x"\nreferences:   []\n');
  const graph = path.join(dir, 'g.json');
  fs.writeFileSync(graph, JSON.stringify({ nodes: [{ id: 'a' }, { id: 'b' }], edges: [] }));
  assert.equal(refs.addReferences(graph, dir), 2);
  assert.equal(fs.readFileSync(path.join(dir, 'a.md'), 'utf8'), 'description: "see b"\nreferences:\n  - concept: b\n    type: references\n');
  assert.equal(fs.readFileSync(path.join(dir, 'b.md'), 'utf8'), 'description: "x"\nreferences:\n  - concept: skills-wiki\n    type: belongs_to\n');
});

test('okf-index: rows, counts and the 120-character cut', () => {
  const page = (name, phase, desc) => `---\nname: ${name}\ntitle: "T ${name}"\nphase: ${phase}\nmodel: m\neffort: high\ndescription: "${desc}"\n---\n`;
  const concepts = [
    index.parseConcept(page('one', 'critical-path', 'short')),
    index.parseConcept(page('two', 'utility', 'x'.repeat(130))),
    index.parseConcept('no front matter'),
  ].filter(Boolean);
  assert.equal(concepts[1].description, `${'x'.repeat(120)}...`);
  const md = index.renderIndex(concepts);
  assert.ok(md.includes('**2 skills** (1 critical-path, 1 utility)'));
  assert.ok(md.includes('| [T one](skills/one.md) | m | high | short |'));
  assert.ok(md.endsWith('`bash scripts/validate-okf.sh --dir specs/skills-wiki/skills`\n'));
});

test('run-benchmark: grading and report shape', () => {
  const sc = (id, grader, extra = {}) => ({ id, grader, ...extra });
  assert.deepEqual(bench.scenarioPassRate(sc('r', { type: 'rubric' }), 3, true), [-1, 'pending_agent_eval']);
  assert.deepEqual(bench.scenarioPassRate(sc('x', { type: 'weird' }), 3, true), [-1, 'unsupported_grader']);
  assert.deepEqual(bench.scenarioPassRate(sc('m', { type: 'code' }), 3, true), [-1, 'missing_command']);
  assert.deepEqual(bench.scenarioPassRate(sc('u', { command: 'true' }), 3, false), [-1, 'unmeasured']);
  assert.deepEqual(bench.scenarioPassRate(sc('p', { command: 'echo PASS' }), 2, true), [1, 'code']);
  assert.deepEqual(bench.scenarioPassRate(sc('f', { command: 'echo FAIL; exit 1' }), 2, true), [0, 'code']);
  // FAIL in the output only blocks the PASS shortcut; the exit code still decides.
  assert.deepEqual(bench.scenarioPassRate(sc('e', { command: 'echo FAIL; exit 0' }), 2, true), [1, 'code']);
  assert.deepEqual(bench.scenarioPassRate(sc('t', { command: 'sleep 0; echo PASS FAIL; exit 3' }), 2, true), [0, 'code']);
  assert.equal(String(bench.passAtK([sc('p', { command: 'true' }, { weight: 3 }), sc('f', { command: 'false' })], 1, true)), '0.75');
  assert.equal(bench.passAtK([sc('r', { type: 'rubric' })], 1, true), null);
  assert.equal(bench.deltaOf(null, new PyFloat(0.5)), null);
  assert.equal(String(bench.deltaOf(new PyFloat(0.3), new PyFloat(0.1))), '0.2');
  assert.match(bench.deltaSummary(null), /^UNMEASURED/);
  assert.match(bench.deltaSummary(new PyFloat(-0.2)), /^REGRESSION: validation Δ -0\.2/);
  assert.match(bench.deltaSummary(new PyFloat(0.02)), /^WARN/);
  assert.match(bench.deltaSummary(new PyFloat(1)), /^OK: validation Δ 1\.0/);
  const [train, validation] = bench.partitionScenarios([{ id: 'a', split: 'train' }, { id: 'b' }, { id: 'c', split: 'validation' }]);
  assert.deepEqual([train.length, validation.length], [1, 2]);
});

test('run-benchmark: the YAML matches PyYAML default_flow_style=False', () => {
  const out = bench.dumpYaml({
    skill: 's', run_date: '2026-12-09', runs_per_scenario: 3,
    train: { pass_at_k_with: null, delta: new PyFloat(0) },
    scenarios: [{ id: 'a', weight: new PyFloat(1), delta: null }, { status: 'pending_agent_eval', id: 'b' }],
    empty: [],
  });
  assert.equal(out, `empty: []
run_date: '2026-12-09'
runs_per_scenario: 3
scenarios:
- delta: null
  id: a
  weight: 1.0
- id: b
  status: pending_agent_eval
skill: s
train:
  delta: 0.0
  pass_at_k_with: null
`);
});

test('sync-bugs-registry: front matter to registry entry and bundle', () => {
  const dir = tmp();
  const file = path.join(dir, 'BUG-1.md');
  fs.writeFileSync(file, '---\nbug_id: BUG-1\nstatus: fixed\ntitle: "A \\"q\\": b"\napproach: \'say "hi"\'\n---\nbody: not front matter\n');
  const e = bugs.parseBug(file);
  assert.deepEqual(e, { id: 'BUG-1', status: 'fixed', severity: 'medium', scope: 'general', title: 'A \\"q\\": b', file: 'bugs/BUG-1.md', approach: 'say "hi"' });
  assert.equal(bugs.registryYaml([e]), '# AUTO-GENERATED — sync-bugs-registry.sh\nbugs:\n  - id: BUG-1\n    status: fixed\n    severity: medium\n    scope: general\n    title: "A \\q\\: b"\n    file: bugs/BUG-1.md\n    approach: "say \'hi\'"\n');
  assert.ok(bugs.okfBundle(e).includes('**Bug:** BUG-1 | **Severity:** medium | **Status:** fixed | **Scope:** general'));
  fs.writeFileSync(path.join(dir, 'BUG-2.md'), 'no front matter');
  assert.equal(bugs.parseBug(path.join(dir, 'BUG-2.md')), null);
});
