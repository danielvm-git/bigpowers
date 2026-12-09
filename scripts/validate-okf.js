#!/usr/bin/env node
// story: e38s09 e45s02
// validate-okf.js — kind-aware, fail-closed provenance gate for OKF bundles.
//
// Replaces the shell validator, which ran one `python3 -c` per field. The output lines, flags and exit codes are the same as before.
//
// Usage: node scripts/validate-okf.js [--dir <path>] [--bundle <file>] [--help]
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const yaml = require('js-yaml');
const { pyRound } = require('./lib/py-compat.js');

const RED = '\x1b[0;31m';
const GREEN = '\x1b[0;32m';
const YELLOW = '\x1b[0;33m';
const NC = '\x1b[0m';

const USAGE = `Usage: scripts/validate-okf.sh [flags]

Flags:
  --dir <path>       Validate all OKF bundles in directory
  --bundle <file>    Validate a single OKF bundle
  --help             Show this message

Description:
  Kind-aware provenance gate for OKF bundles. Without flags, validates all
  bundles in specs/metrics/ AND specs/migrations/. NEVER gates on a specific
  metric value — only on provenance and schema conformance.

  OKF kinds validated:
    story-metrics       — effort/lead-time provenance (e40)
    spec-migration      — migration bundle schema (e44)
    migration-registry  — registry index integrity (e44)
    concept             — domain concept / wiki entry (e45)
    verification-report — compliance/golden suite gate report (e45)
`;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Python repr() of a parsed value (strings quoted, True/False/None, {'k': v}). */
function pyRepr(v) {
  if (v === null || v === undefined) return 'None';
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (typeof v === 'string') return pyStrRepr(v);
  if (Array.isArray(v)) return `[${v.map(pyRepr).join(', ')}]`;
  if (v instanceof Date) return String(v);
  if (isObj(v)) return `{${Object.entries(v).map(([k, x]) => `${pyStrRepr(k)}: ${pyRepr(x)}`).join(', ')}}`;
  return String(v);
}

function pyStrRepr(s) {
  const q = s.includes("'") && !s.includes('"') ? '"' : "'";
  const body = s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t');
  return q + (q === "'" ? body.replace(/'/g, "\\'") : body) + q;
}

/** What Python's print() shows for a parsed value. */
function pyPrint(v) {
  return typeof v === 'string' ? v : pyRepr(v);
}

/** d.get(key, default) for a front-matter value that may not be a mapping. */
const get = (d, key, dflt = '') => (isObj(d) && key in d ? d[key] : dflt);

/** The text a shell `$(...)` would capture from print(d.get(key, '')). */
const field = (d, key) => pyPrint(get(d, key)).replace(/\n+$/, '');

const nullish = (v) => v === '' || v === 'null' || v === 'None';
const nullishOrEmpty = (v) => nullish(v) || v === '[]';

/** len() of a list, mapping or string; null when Python would raise. */
function pyLen(v) {
  if (Array.isArray(v) || typeof v === 'string') return v.length;
  if (isObj(v)) return Object.keys(v).length;
  return null;
}

const fixed1 = (x) => pyRound(Number(x), 1).toFixed(1);

class Run {
  constructor(root) {
    this.root = root;
    this.failed = false;
    this.out = [];
  }
  say(line) { this.out.push(line); }
  fail(name, msg) { this.say(`${RED}FAIL${NC} ${name}: ${msg}`); this.failed = true; }
  pass(name, msg) { this.say(`${GREEN}PASS${NC} ${name} (${msg})`); }
  skip(msg) { this.say(`${YELLOW}SKIP${NC} ${msg}`); }
}

/** Front matter as an object; null when it is missing or unparseable. */
function parseFrontmatter(file) {
  const parts = fs.readFileSync(file, 'utf8').split('---');
  if (parts.length < 3) return null;
  try {
    const fm = yaml.load(parts[1]);
    return fm === undefined || fm === null ? null : fm;
  } catch {
    return null;
  }
}

function missingKeys(run, name, fm, keys, isNull = nullish) {
  let errs = 0;
  for (const key of keys) {
    if (isNull(field(fm, key))) {
      run.say(`${RED}FAIL${NC} ${name}: missing required key '${key}'`);
      errs += 1;
    }
  }
  if (errs) run.failed = true;
  return errs;
}

function validateStoryMetrics(run, fm, name) {
  if (missingKeys(run, name, fm, ['id', 'epic', 'bcps', 'commit_range', 'source', 'generated_at', 'generator'])) return;

  const source = field(fm, 'source');
  const wordOk = ` measured estimated backfilled `.includes(` ${source} `);
  if (!wordOk) {
    run.fail(name, `invalid source '${source}' — must be measured|estimated|backfilled`);
    return;
  }
  const generator = field(fm, 'generator');
  if (generator !== 'scripts/record-cycle-time.sh') {
    run.fail(name, `wrong generator '${generator}' — expected scripts/record-cycle-time.sh`);
    return;
  }
  const range = field(fm, 'commit_range');
  if (source !== 'estimated') {
    const r = spawnSync('git', ['-C', run.root, 'log', '--oneline', '-1', range], { stdio: 'ignore' });
    if (r.status !== 0) {
      run.fail(name, `commit_range '${range}' does not resolve`);
      return;
    }
  }
  const effort = get(fm, 'effort', {});
  const hours = isObj(effort) ? effort.effort_hours : undefined;
  if (hours === undefined || hours === null || (typeof hours !== 'number' && typeof hours !== 'boolean')) {
    run.fail(name, 'effort.effort_hours missing or null');
    return;
  }
  if (hours < 0) {
    run.fail(name, 'effort_hours out of bounds');
    return;
  }
  run.pass(name, `source=${source}, generator=${generator}, commit_range resolves`);
}

function validateSpecMigration(run, fm, name) {
  if (missingKeys(run, name, fm, ['id', 'title', 'since_version', 'order', 'actions_needed'], nullishOrEmpty)) return;

  const fp = get(fm, 'fingerprint', {});
  const any = isObj(fp) ? pyLen(get(fp, 'any', [])) : null;
  const fpCount = any ?? 0;
  if (fpCount === 0) {
    run.fail(name, 'fingerprint.any is empty — no detection criteria');
    return;
  }
  const actions = pyLen(get(fm, 'actions_needed', []));
  run.pass(name, `actions=${actions ?? ''}, fingerprint has ${fpCount} check(s)`);
}

function validateMigrationRegistry(run, fm, name) {
  const migrations = get(fm, 'migrations', []);
  const count = pyLen(migrations) ?? 0;
  if (count === 0) {
    run.fail(name, 'migrations list is empty');
    return;
  }
  // A string or a mapping iterates characters or keys, none of which is a migration.
  const items = Array.isArray(migrations) ? migrations : [null];
  for (const m of items) {
    if (!isObj(m)) {
      run.fail(name, "migration '?' missing id/file/status");
      return;
    }
    if (!['id', 'file', 'status'].every((k) => k in m)) {
      run.fail(name, `migration '${pyPrint(get(m, 'id', '?'))}' missing id/file/status`);
      return;
    }
  }
  run.pass(name, `${count} migrations indexed`);
}

function validateConcept(run, fm, name) {
  let errs = missingKeys(run, name, fm, ['id', 'title', 'category']);
  const refs = get(fm, 'references', []);
  const refCount = Array.isArray(refs) ? refs.length : 0;
  if (refCount === 0) {
    run.say(`${RED}FAIL${NC} ${name}: references[] is empty or missing`);
    errs += 1;
  }
  if (errs) { run.failed = true; return; }
  run.pass(name, `category=${field(fm, 'category')}, ${refCount} reference(s)`);
}

const GATE_STATUSES = ['pass', 'pass-warn', 'fail', 'concerns', 'waived'];

function validateVerificationReport(run, fm, name) {
  if (missingKeys(run, name, fm, ['score', 'gate_status', 'threshold', 'total_pass', 'total_fail', 'generated_by'])) return;

  const gs = field(fm, 'gate_status');
  // pass-warn is what audit-compliance-report.sh writes for a score of 94-96 (BUG-2026-12-09).
  if (!GATE_STATUSES.includes(gs)) {
    run.fail(name, `invalid gate_status '${gs}' — must be pass|pass-warn|fail|concerns|waived`);
    return;
  }
  const score = get(fm, 'score', null);
  if (typeof score !== 'number') {
    run.fail(name, 'score missing or not numeric');
    return;
  }
  if (score < 0 || score > 100) {
    run.fail(name, 'score out of bounds (0-100)');
    return;
  }
  const thresholdText = field(fm, 'threshold');
  const threshold = Number(thresholdText);
  if (thresholdText.trim() === '' || !Number.isFinite(threshold)) {
    run.fail(name, `threshold '${thresholdText}' is not numeric`);
    return;
  }
  run.pass(name, `score=${fixed1(score)}, gate=${gs}, threshold=${fixed1(threshold)}`);
}

const SOURCES = new Set(['measured', 'estimated', 'backfilled', 'absent', 'mixed']);
const BREAKDOWN_KEYS = new Set(['measured', 'estimated', 'backfilled', 'absent']);

/** Python list repr of sorted strings, e.g. ['a', 'b']. */
const pyList = (xs) => `[${xs.map((x) => `'${x}'`).join(', ')}]`;

function validateReceipts(run) {
  const file = path.join(run.root, 'specs/receipts.json');
  if (!fs.existsSync(file)) { run.skip('receipts.json not found'); return; }
  let d;
  try {
    d = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    run.failed = true;
    return;
  }
  if (!isObj(d)) { run.failed = true; return; }
  let errs = 0;
  const bad = (sec, msg) => { run.say(`FAIL: receipts.json — ${sec}: ${msg}`); errs += 1; };
  for (const sec of ['compliance', 'golden_suite', 'metrics', 'traceability']) {
    const data = d[sec];
    if (data === undefined || data === null) continue;
    if (!isObj(data)) { run.failed = true; return; }
    const src = get(data, 'source', '');
    if (!src) { bad(sec, 'missing source tag'); continue; }
    if (!SOURCES.has(src)) { bad(sec, `unknown source "${src}"`); continue; }
    const hasValue = 'value' in data;
    if (src === 'absent' && hasValue) { bad(sec, 'tagged absent but carries value'); continue; }
    if (src !== 'absent' && !hasValue) { bad(sec, `tagged ${src} but missing value`); continue; }
    // A blended reading must show its parts (e83s03), and the parts must sum to
    // the total it claims — otherwise 'mixed' is just an unmeasured label.
    if (src === 'mixed') {
      const v = data.value;
      const sb = isObj(v) ? v.source_breakdown : null;
      if (!isObj(sb) || Object.keys(sb).length === 0) {
        bad(sec, 'tagged mixed but carries no value.source_breakdown');
        continue;
      }
      const unknown = Object.keys(sb).filter((k) => !BREAKDOWN_KEYS.has(k)).sort();
      if (unknown.length) { bad(sec, `source_breakdown has unknown keys ${pyList(unknown)}`); continue; }
      const total = isObj(v) ? v.story_count : null;
      const sum = Object.values(sb).reduce((a, b) => a + b, 0);
      if (total !== undefined && total !== null && sum !== total) {
        bad(sec, `source_breakdown sums to ${sum} but story_count is ${total}`);
        continue;
      }
    }
  }
  run.say(errs === 0 ? 'PASS receipts.json' : `${errs} violation(s) in receipts.json`);
  if (errs) run.failed = true;
}

function validateBundle(run, file) {
  const name = path.basename(file);
  const fm = parseFrontmatter(file);
  if (fm === null) { run.fail(name, 'cannot parse YAML frontmatter'); return; }

  const type = field(fm, 'type');
  if (!type) { run.fail(name, "OKF v0.1 — missing required 'type' field"); return; }
  if (name === 'index.md' && type !== 'Index') {
    run.fail(name, `OKF v0.1 — index.md must have type: Index (got '${type}')`);
    return;
  }
  const kind = field(fm, 'okf_kind');
  switch (kind) {
    case 'story-metrics': validateStoryMetrics(run, fm, name); break;
    case 'spec-migration': validateSpecMigration(run, fm, name); break;
    case 'migration-registry': validateMigrationRegistry(run, fm, name); break;
    case 'concept': validateConcept(run, fm, name); break;
    case 'verification-report': validateVerificationReport(run, fm, name); break;
    case '': run.skip(`${name}: no okf_kind — not an OKF bundle`); break;
    default: run.skip(`${name}: unknown okf_kind '${kind}'`);
  }
}

function scanDir(run, dir) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    run.say(`${RED}FAIL${NC} directory not found: ${dir}`);
    run.failed = true;
    return;
  }
  let count = 0;
  const files = fs.readdirSync(dir).filter((n) => n.endsWith('.okf.md')).sort();
  for (const n of files) {
    const f = path.join(dir, n);
    if (!fs.statSync(f).isFile()) continue;
    if (fs.readFileSync(f, 'utf8').split('\n')[0] === '---') {
      validateBundle(run, f);
      count += 1;
    }
  }
  if (count === 0) run.skip(`no OKF bundles found in ${dir}`);
}

function main(argv) {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (top.status !== 0) {
    console.log('validate-okf: not inside a git repo');
    return 1;
  }
  const root = top.stdout.trim();
  const dirs = argv.length === 0 ? [path.join(root, 'specs/metrics'), path.join(root, 'specs/migrations')] : [];
  let bundle = '';
  for (let i = 0; i < argv.length;) {
    const a = argv[i];
    if (a === '--dir') { dirs.push(argv[i + 1]); i += 2; }
    else if (a === '--bundle') { bundle = argv[i + 1]; i += 2; }
    else if (a === '--help' || a === '-h') { process.stdout.write(USAGE); return 0; }
    else { console.error(`validate-okf: unknown flag: ${a}`); return 2; }
  }

  const run = new Run(root);
  console.log('validate-okf: scanning for OKF bundles...');
  if (bundle) {
    if (!fs.existsSync(bundle) || !fs.statSync(bundle).isFile()) {
      console.log(`${RED}FAIL${NC} bundle not found: ${bundle}`);
      return 1;
    }
    validateBundle(run, bundle);
  } else if (dirs.length) {
    for (const d of dirs) scanDir(run, d);
  } else {
    console.error('validate-okf: nothing to validate (no --dir or --bundle)');
    return 1;
  }
  validateReceipts(run);
  process.stdout.write(run.out.map((l) => `${l}\n`).join(''));
  return run.failed ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
