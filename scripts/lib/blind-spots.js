#!/usr/bin/env node
// story: e53s01
// story: e38s04
// story: BUG-2026-12-08-tier1-scripts-need-python
'use strict';
/*
 * TEA-inspired heuristic blind-spot detector (Node port of blind-spots.py).
 *
 * Reads execution-status.yaml + traceability-matrix.json, runs 7 structural
 * quality checks, and emits specs/blind-spots.json.
 *
 * Usage (from scripts/check-blind-spots.sh):
 *   node scripts/lib/blind-spots.js <repo_root> <blind_spots_json> <exec_status_yaml>
 *       <matrix_json> <verifications_dir> <epics_dir>
 */

const fs = require('fs');
const path = require('path');
const { pyDumps, pySuffix, pyStem, isoNow, pySlice, writeTextAtomic } = require('./py-compat');

const [ROOT, BLIND_SPOTS_JSON, EXEC_STATUS, MATRIX_JSON, VERIFICATIONS_DIR, EPICS_DIR] = process.argv.slice(2);
const findings = [];
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * development_status → { id: status }. Kept line-for-line with the Python original,
 * whose regex demands leading whitespace on an already-stripped line, so it never
 * matches and this returns {} — checks A, B, C and F never fire
 * (BUG-2026-12-08-blind-spots-status-parser-vacuous).
 */
function parseExecStatus(file) {
  const status = {};
  if (!fs.existsSync(file)) return status;
  let inDevStatus = false;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const stripped = line.trim();
    if (stripped.startsWith('development_status:')) { inDevStatus = true; continue; }
    if (!inDevStatus) continue;
    if (stripped.includes(':') && !stripped.startsWith('#')) {
      const m = /^\s+(\S+):\s*"([^"]*)"/.exec(stripped);
      if (m) status[m[1]] = m[2];
    }
  }
  return status;
}
const devStatus = parseExecStatus(EXEC_STATUS);

const matrix = fs.existsSync(MATRIX_JSON) ? JSON.parse(fs.readFileSync(MATRIX_JSON, 'utf8')) : null;
const taggedFiles = new Map();
const fileStoryCounts = new Map();
for (const s of matrix?.stories || []) {
  for (const link of s.links || []) {
    if (!taggedFiles.has(s.id)) taggedFiles.set(s.id, []);
    taggedFiles.get(s.id).push(link.file);
    if (!fileStoryCounts.has(link.file)) fileStoryCounts.set(link.file, new Set());
    fileStoryCounts.get(link.file).add(s.id);
  }
}

const CODE_EXTENSIONS = new Set(['.sh', '.py', '.js', '.ts', '.jsx', '.tsx', '.md', '.yaml', '.yml', '.cjs', '.mjs', '.json']);
const SKIP_DIRS = new Set(['.git', 'node_modules', '.cursor', '.gemini', '.pi', 'specs', 'dist', 'build', '__pycache__', '.bigpowers']);
const CODE_ONLY = new Set(['.sh', '.py', '.js', '.ts', '.jsx', '.tsx']);

/** os.walk(ROOT) minus SKIP_DIRS; symlinked directories are listed but not entered. */
function walkCode(dir, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) out.push(...walkCode(abs, r));
      continue;
    }
    if (e.isSymbolicLink() && isDir(abs)) continue;
    // Python checked every part of the absolute path against SKIP_DIRS.
    if (CODE_EXTENSIONS.has(pySuffix(e.name)) && !abs.split(path.sep).some((p) => SKIP_DIRS.has(p))) out.push(r);
  }
  return out;
}
const allCodeFiles = walkCode(ROOT);

const TEST_PATTERNS = [/(^|\/)test(s)?\//i, /(^|\/)__tests__\//i, /\.test\./i, /\.spec\./i, /_test\./i, /test_/i];

function hasTestFiles(codeFiles) {
  return codeFiles.some((cf) => {
    const dir = path.dirname(cf);
    const stem = pyStem(cf);
    return allCodeFiles.some((tf) => {
      const name = path.basename(tf);
      const sameDirTest = path.dirname(tf) === dir && TEST_PATTERNS.some((p) => p.test(name));
      if (sameDirTest && name.includes(stem)) return true;
      return ['tests', 'test', '__tests__'].some((t) => tf.includes(path.join(dir, t)) && name.includes(stem));
    });
  });
}
const codeOnly = (files) => files.filter((f) => CODE_ONLY.has(pySuffix(f)) && !f.includes('SKILL.md'));
const add = (finding) => findings.push(finding);

// Check A: verify-gap
for (const [sid, status] of Object.entries(devStatus)) {
  if (status === 'done' && !fs.existsSync(path.join(VERIFICATIONS_DIR, `${sid}-verify.yaml`))) {
    add({ check: 'verify-gap', story_id: sid, severity: 'HIGH',
      description: `Story ${sid} is marked done but no verification evidence exists at specs/verifications/${sid}-verify.yaml`,
      remediation: `Run verify-work for ${sid} or create the verification evidence file` });
  }
}

// Check B: test-gap
for (const [sid, files] of taggedFiles) {
  if (!['done', 'active'].includes(devStatus[sid]) || hasTestFiles(files)) continue;
  const code = codeOnly(files);
  if (code.length) {
    add({ check: 'test-gap', story_id: sid, severity: 'MEDIUM',
      description: `Story ${sid} has ${code.length} tagged code file(s) with no matching test files`,
      remediation: `Add test coverage for the tagged files: ${code.slice(0, 3).join(', ')}` });
  }
}

/** Live capsule dirs (not archive/), by name. */
const capsuleDirs = () => (isDir(EPICS_DIR) ? fs.readdirSync(EPICS_DIR) : []).sort(byName)
  .map((n) => path.join(EPICS_DIR, n)).filter((d) => isDir(d) && path.basename(d) !== 'archive');
const tasksIn = (dir, re) => fs.readdirSync(dir).filter((n) => re.test(n)).sort(byName);

// Check C: epic-orphan
for (const dir of capsuleDirs()) {
  if (!fs.existsSync(path.join(dir, 'epic.yaml'))) continue;
  for (const name of tasksIn(dir, /^e.*[0-9]-tasks\.yaml$/)) {
    const sid = /^(e\d+s\d+)/.exec(name)?.[1];
    const orphan = sid && ['done', 'active'].includes(devStatus[sid] ?? 'backlog') && !taggedFiles.has(sid);
    if (orphan) {
      add({ check: 'epic-orphan', story_id: sid, severity: 'LOW',
        description: `Story ${sid} has capsule tasks but no story tags found in any code file`,
        remediation: `Add \`// story: ${sid}\` tags to implementing files` });
    }
  }
}

// Check D: stale-tag (the matrix list is sorted; Python iterated a set in hash order)
for (const sid of new Set(matrix?.summary?.stale_tags || [])) {
  add({ check: 'stale-tag', story_id: sid, severity: 'LOW',
    description: `Story ${sid} is marked done but still has story tags in code`,
    remediation: `Remove \`// story: ${sid}\` tags from files or confirm the story should remain done` });
}

// Check E: double-tag
for (const [file, sids] of fileStoryCounts) {
  if (sids.size > 1) {
    add({ check: 'double-tag', file, severity: 'MEDIUM',
      description: `File '${file}' is tagged with multiple stories: ${[...sids].sort(byName).join(', ')}`,
      remediation: "Review whether this file genuinely implements multiple stories. If it's a shared utility, this is acceptable." });
  }
}

// Check F: bootstrap-testless
for (const sid of Object.keys(devStatus).sort(byName)) {
  if (devStatus[sid] !== 'active' || !taggedFiles.has(sid)) continue;
  const files = taggedFiles.get(sid);
  const code = codeOnly(files);
  if (code.length && !hasTestFiles(files)) {
    add({ check: 'bootstrap-testless', story_id: sid, severity: 'HIGH',
      description: `Active story ${sid} has ${code.length} tagged code file(s) but no test files detected`,
      remediation: `Add test files for: ${code.slice(0, 3).join(', ')}` });
  }
}

// Check G: sc-gap
for (const dir of capsuleDirs()) {
  const epicId = /^(e\d+)/.exec(path.basename(dir))?.[1];
  if (!epicId || !fs.existsSync(path.join(ROOT, 'specs', 'tech-architecture', `${epicId}-TEST_PLAN_LATEST.md`))) continue;
  for (const name of tasksIn(dir, /^e.*s[0-9].*-tasks\.yaml$/)) {
    const sid = /^(e\d+s\d+)/.exec(name)?.[1];
    if (!sid || !fs.readFileSync(path.join(dir, name), 'utf8').includes('risk: P0')) continue;
    const found = (taggedFiles.get(sid) || []).some((f) => {
      const abs = path.join(ROOT, f);
      return fs.existsSync(abs) && fs.readFileSync(abs, 'utf8').includes(`SC-${sid}-P0`);
    });
    if (!found) {
      add({ check: 'sc-gap', story_id: sid, severity: 'MEDIUM',
        description: `P0 story ${sid} has a TEST_PLAN but no \`scenario: SC-${sid}-P0-*\` tags found in its implementing files`,
        remediation: `Add \`// scenario: SC-${sid}-P0-XX\` tags to the test files for this story` });
    }
  }
}

// Deduplicate on (check, story_id or file)
const seen = new Set();
const deduped = findings.filter((f) => {
  const key = `${f.check}\0${f.story_id ?? f.file ?? ''}`;
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
});

const count = (sev) => deduped.filter((f) => f.severity === sev).length;
const [high, medium, low] = [count('HIGH'), count('MEDIUM'), count('LOW')];
writeTextAtomic(BLIND_SPOTS_JSON, pyDumps({
  generated_at: isoNow(),
  version: '1.0',
  summary: { total_findings: deduped.length, high, medium, low },
  findings: deduped,
}));

console.log(`check-blind-spots.sh: ${deduped.length} findings (${high} HIGH, ${medium} MEDIUM, ${low} LOW)`);
for (const f of deduped) console.log(`  [${f.severity}] ${f.check}: ${pySlice(f.description, 100)}`);
if (high > 0) {
  console.log(`\n⚠️  ${high} HIGH-severity finding(s) — review specs/blind-spots.json`);
  process.exit(1);
}
