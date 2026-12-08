#!/usr/bin/env bash
# story: BUG-2026-12-08-tier1-scripts-need-python
# sync-status-from-epics.sh — seed execution-status.yaml keys from epic shards
#
# SEEDER, NOT A RECONCILER. `keys` is preloaded from execution-status.yaml
# itself and applied with setdefault(), so an already-present key keeps its
# existing value; epic.yaml's stories[].status is never read. Running this does
# NOT pull a capsule's status into the SoT — it only adds missing keys and
# refreshes task counters. Drift between a capsule and the SoT is detected by
# scripts/golden-g12-status-consistency.sh (G-12), not corrected here.
# See specs/bugs/BUG-2026-07-26-planning-sot-drift.md.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/lib/skill-common.sh"
resolve_repo_root
SPECS="$REPO_ROOT/specs"
OUT="$SPECS/execution-status.yaml"
EPICS="$SPECS/epics"

node - "$SCRIPT_DIR/lib/bp-yaml.js" "$EPICS" "$OUT" <<'JS'
const fs = require('fs');
const path = require('path');
// bp-yaml's js-yaml: resolves from the bigpowers package even through a scripts/ symlink.
const { yaml } = require(process.argv[2]);
const [epicsDir, out] = process.argv.slice(3);
const specsDir = path.dirname(epicsDir);

// Output must match the former Python writer byte for byte: a YAML float keeps
// its float-ness (Python prints 7.0, not 7), and `a or b` uses Python truthiness.
class PyFloat {
  constructor(value) { this.value = value; }
  toString() { return Number.isInteger(this.value) ? this.value.toFixed(1) : String(this.value); }
}
const floatType = new yaml.Type('tag:yaml.org,2002:float', {
  kind: 'scalar',
  resolve: yaml.types.float.resolve,
  construct: (data) => new PyFloat(yaml.types.float.construct(data)),
});
const SCHEMA = yaml.CORE_SCHEMA.extend({ implicit: [floatType] });
const tryLoad = (file) => {
  try { return yaml.load(fs.readFileSync(file, 'utf8'), { schema: SCHEMA }) ?? {}; } catch { return undefined; }
};
const truthy = (v) => (v instanceof PyFloat ? v.value !== 0 : Boolean(v));
const pyOr = (a, b) => (truthy(a) ? a : b) ?? null;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof PyFloat);
const isDir = (p) => fs.existsSync(p) && fs.statSync(p).isDirectory();
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/** Entries of dir whose names match re, sorted like Python's sorted(Path.glob()). */
const listMatching = (dir, re, wantDir) => (isDir(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : [])
  .filter((e) => re.test(e.name) && e.isDirectory() === wantDir)
  .map((e) => path.join(dir, e.name)).sort(byName);

/** Python str() of a scalar: keeps `5.0`-style floats out of reach, prints bools as True/False. */
const pyStr = (v) => (typeof v === 'boolean' ? (v ? 'True' : 'False') : String(v));
function yamlStr(s) {
  if (!s) return "''";
  if ([...":{}[]&*?|>-;!%@`,\"\n\t#'"].some((c) => s.includes(c))
    || s.startsWith(' ') || s.endsWith(' ') || /^[0-9]/.test(s)) {
    return `'${s.replace(/'/g, "''")}'`;
  }
  return s;
}
function yamlVal(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number' || v instanceof PyFloat) return String(v);
  return yamlStr(String(v));
}

// development_status keys are preloaded from the existing file (seeder, not reconciler)
const keys = new Map();
const existingPath = path.join(specsDir, 'execution-status.yaml');
if (fs.existsSync(existingPath)) {
  const re = /^ {2}([a-z0-9._-]+):[ \t]*(\S+)?[ \t]*$/gm;
  for (const m of fs.readFileSync(existingPath, 'utf8').matchAll(re)) if (m[2]) keys.set(m[1], m[2]);
}
const setDefault = (k, v) => { if (!keys.has(k)) keys.set(k, v); return keys.get(k); };

// --- wsjf/tier per epic from release-plan.yaml ---
const rpEpics = {};
const rp = tryLoad(path.join(specsDir, 'release-plan.yaml'));
for (const ep of (isObj(rp) && Array.isArray(rp.epics) ? rp.epics : [])) {
  if (!isObj(ep) || !ep.id) continue;
  rpEpics[ep.id] = {};
  if ('wsjf' in ep) rpEpics[ep.id].wsjf = ep.wsjf;
  if ('tier' in ep) rpEpics[ep.id].tier = ep.tier;
}

// --- epic sources: capsule dirs + flat YAML, in epicsDir and its immediate subdirs ---
const sources = [];
const seen = new Set();
const addSource = (file) => {
  const ed = tryLoad(file);
  if (isObj(ed) && ed.id && !seen.has(ed.id)) { sources.push([String(ed.id), file]); seen.add(ed.id); }
};
const roots = isDir(epicsDir) ? [epicsDir, ...listMatching(epicsDir, /^/, true)] : [];
for (const root of roots) {
  for (const capsule of listMatching(root, /^e/, true)) {
    const ey = path.join(capsule, 'epic.yaml');
    if (fs.existsSync(ey)) addSource(ey);
  }
  for (const file of listMatching(root, /^e.*\.yaml$/, false)) {
    if (!/e\d+s\d+/.test(path.basename(file, '.yaml'))) addSource(file);
  }
}
sources.sort((a, b) => byName(a[0], b[0]) || byName(a[1], b[1]));

const RISK = { P0: 4, P1: 3, P2: 2, P3: 1 };
const SEC = { high: 4, medium: 3, low: 2, none: 1 };
/** Highest-ranked value among the tasks; a story-level value wins when it outranks them. */
function maxRank(tasks, storyLevel, field, rank) {
  let best = null; let bestRank = 0;
  for (const t of tasks) {
    const v = isObj(t) ? t[field] : undefined;
    if (rank[v] > bestRank) { bestRank = rank[v]; best = v; }
  }
  return rank[storyLevel] > bestRank ? storyLevel : best;
}
const emptyStory = (status, title, bcps, eid) => ({
  status, title, bcps, epic: eid, tasks_total: 0, tasks_passing: 0, tasks_failing: 0, risk_max: null, security_max: null,
});

const epicsOut = {};
const storiesOut = {};
for (const [eid, epicPath] of sources) {
  const ed = tryLoad(epicPath);
  if (ed === undefined) continue;
  const status = setDefault(eid, 'backlog');
  const rpe = rpEpics[eid] || {};
  epicsOut[eid] = { status, title: ed.title ?? '', wsjf: rpe.wsjf ?? null, total_bcps: pyOr(ed.total_bcps, ed.bcps) };
  if ('tier' in rpe) epicsOut[eid].tier = rpe.tier;

  const capsuleDir = path.dirname(epicPath);
  for (const story of Array.isArray(ed.stories) ? ed.stories : []) {
    if (!isObj(story) || !story.id || !/^e\d+s\d+$/.test(String(story.id))) continue;
    const sid = String(story.id);
    const st = emptyStory(setDefault(sid, 'backlog'), story.title ?? '', pyOr(story.bcp, story.bcps), eid);
    storiesOut[sid] = st;

    let tf = null;
    for (const re of [new RegExp(`^${sid}-tasks\\.yaml$`), new RegExp(`^${sid}.*\\.yaml$`)]) {
      tf = listMatching(capsuleDir, re, false).map(tryLoad).find((d) => isObj(d) && 'tasks' in d) || null;
      if (tf) break;
    }
    if (!tf) continue;
    const tasks = Array.isArray(tf.tasks) ? tf.tasks : [];
    st.tasks_total = tasks.length;
    st.tasks_passing = tasks.filter((t) => isObj(t) && ['done', 'passing'].includes(t.status)).length;
    st.tasks_failing = tasks.filter((t) => isObj(t) && t.status === 'failing').length;
    st.risk_max = maxRank(tasks, tf.risk, 'risk', RISK);
    st.security_max = maxRank(tasks, tf.security, 'security', SEC);
  }

  // stories/ subdirectory (future-proofing)
  for (const file of listMatching(path.join(capsuleDir, 'stories'), /^e.*s.*\.md$/, false)) {
    const m = /^(e\d+s\d+)/.exec(path.basename(file, '.md'));
    if (!m) continue;
    const status = setDefault(m[1], 'backlog');
    if (!(m[1] in storiesOut)) storiesOut[m[1]] = emptyStory(status, '', null, eid);
  }
}

// --- output ---
const lines = ['development_status:'];
for (const k of [...keys.keys()].sort(byName)) lines.push(`  ${k}: ${keys.get(k)}`);
lines.push('', 'epics:');
for (const eid of Object.keys(epicsOut).sort(byName)) {
  const ep = epicsOut[eid];
  lines.push(`  ${eid}:`, `    status: ${yamlVal(ep.status)}`, `    title: ${yamlStr(ep.title)}`);
  if (ep.wsjf != null) lines.push(`    wsjf: ${pyStr(ep.wsjf)}`);
  if (ep.tier != null) lines.push(`    tier: ${pyStr(ep.tier)}`);
  if (ep.total_bcps != null) lines.push(`    total_bcps: ${pyStr(ep.total_bcps)}`);
}
lines.push('', 'stories:');
for (const sid of Object.keys(storiesOut).sort(byName)) {
  const st = storiesOut[sid];
  lines.push(`  ${sid}:`, `    status: ${yamlVal(st.status)}`, `    title: ${yamlStr(st.title)}`);
  if (st.bcps != null) lines.push(`    bcps: ${pyStr(st.bcps)}`);
  lines.push(`    epic: ${yamlVal(st.epic)}`, `    tasks_total: ${st.tasks_total}`,
    `    tasks_passing: ${st.tasks_passing}`, `    tasks_failing: ${st.tasks_failing}`);
  if (st.risk_max != null) lines.push(`    risk_max: ${yamlVal(st.risk_max)}`);
  if (st.security_max != null) lines.push(`    security_max: ${yamlVal(st.security_max)}`);
}
lines.push('');

const tmp = `${out}.${process.pid}.tmp`;
fs.writeFileSync(tmp, lines.join('\n'));
fs.renameSync(tmp, out);
console.log(`sync-status-from-epics: wrote ${out} (${keys.size} development keys, ${Object.keys(epicsOut).length} epics, ${Object.keys(storiesOut).length} stories)`);
JS
