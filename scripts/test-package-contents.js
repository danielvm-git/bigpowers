#!/usr/bin/env node
// story: BUG-2026-12-08-tier1-scripts-need-python
// story: BUG-2026-12-19-npm-skill-docs-links-dangle
// story: e86s03 e86s04
// Gate: the npm package ships every script a consumer project needs and none of
// the maintainer-only Tier 2 tests (specs/SCRIPTS_LEAN_MAP_LATEST.md, step 3).
//
// `bigpowers init` links the shipped scripts/ tree into a user project, so
// .npmignore decides what a skill can reach there. A script excluded from the
// package but called by a Tier 1 script fails in the field, not in this repo,
// so this gate packs (dry run) and walks the reference closure of the Tier 1
// entry points, the CLI in bin/, and the hooks. It over-approximates on purpose:
// a mention in a comment counts, so it can only demand too much, never too little.
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

// Skill-facing entry points (Tier 1). Keep in step with the lean map.
const TIER1 = `bp-timing bp-yaml-set bp-yaml-snapshot bp-read-agents bp-churn-rank bp-opensrc-check
land-branch sync-status-from-epics validate-specs-yaml audit-compliance trace-stories check-blind-spots
run-gate-trace-verify check-spec-drift record-cycle-time run-smoke check-import-boundaries
check-stale-locks cleanup-worktrees wait-for-ci generate-allure-report validate-contracts
verify-adversarial verify-tdd-red-commit run-story-verify wire-ci migrate-version
check-spec-version-gap`.split(/\s+/).map((n) => `scripts/${n}.sh`);

// Never shipped: the Tier 2 tests and probes, and the A/B eval harness (Python, maintainer only).
const FORBIDDEN = [/^tests\//, /^scripts\/test-/, /^scripts\/golden-/, /^scripts\/run-golden-suite\.sh$/,
  /^scripts\/(mcp-smoke|omp-guard-probe|omp-smoke)\.ts$/,
  /^scripts\/(run-ab-eval|ab-sandbox)\.sh$/, /^scripts\/lib\/ab[-_]/, /__pycache__/];

// Mentioned by shipped files but not required. Each one is guarded or only named in a comment.
const OPTIONAL = new Set([
  'scripts/yaml-tools.py', // comment in lib/bp-yaml.js: the file it replaced
  'scripts/test-guard-git-normalize.js', // comment in hooks/ and lib/git-argv.js: the gate that compares them
  'scripts/test-guard-git-normalize.sh', // the same gate, under its old name, in extensions/omp-hooks.ts
  'scripts/golden-g12-status-consistency.sh', // comment in sync-status-from-epics.sh
]);

function packedFiles() {
  const r = spawnSync('npm', ['pack', '--dry-run', '--ignore-scripts', '--json'], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`npm pack --dry-run failed: ${r.stderr.trim()}`);
  return new Set(JSON.parse(r.stdout)[0].files.map((f) => f.path));
}

const isFile = (rel) => {
  try { return fs.statSync(path.join(ROOT, rel)).isFile(); } catch { return false; }
};

function refsOf(rel) {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const out = new Set();
  const dir = path.posix.dirname(rel);
  for (const m of src.matchAll(/scripts\/([A-Za-z0-9_./-]+\.(?:sh|js|cjs|mjs|py|yaml|json))/g)) out.add(`scripts/${m[1]}`);
  for (const m of src.matchAll(/\blib\/([A-Za-z0-9_.-]+\.(?:sh|js|cjs|mjs|py|yaml|json))/g)) out.add(`scripts/lib/${m[1]}`);
  for (const m of src.matchAll(/(?:SCRIPT_DIR|ROOT_DIR|REPO_ROOT|dirname[^)]*\))\}?\/([A-Za-z0-9_./-]+\.(?:sh|js|py))/g)) {
    for (const c of [path.posix.join(dir, m[1]), `scripts/${m[1]}`]) if (isFile(c)) { out.add(c); break; }
  }
  for (const m of src.matchAll(/require\(['"](\.\.?\/[^'"]+)['"]\)/g)) {
    for (const ext of ['', '.js', '.cjs', '.json']) {
      const c = path.posix.normalize(path.posix.join(dir, m[1] + ext));
      if (isFile(c)) { out.add(c); break; }
    }
  }
  return out;
}

function walk(rel) {
  return fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(`${rel}/${e.name}`) : [`${rel}/${e.name}`]));
}

function closure(entries) {
  const seen = new Set();
  const missing = new Set();
  const stack = [...entries];
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f)) continue;
    if (!isFile(f)) { missing.add(f); continue; }
    seen.add(f);
    for (const r of refsOf(f)) if (!seen.has(r)) stack.push(r);
  }
  return { seen, missing };
}

// A relative link in a shipped SKILL.md must land on a packed file. check-skill-links passes in
// the repo, where docs/ exists, and still dangles in an npm install when .npmignore drops its target (#258).
function dangling(packed) {
  const { linkRe, isNonRelative, stripCodeSpans } = require('./lib/link-utils');
  const out = [];
  for (const f of packed) {
    if (!/^(\.pi\/)?skills\/[^/]+\/SKILL\.md$/.test(f)) continue;
    const text = stripCodeSpans(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    for (const m of text.matchAll(linkRe())) {
      const target = m[2].split('#')[0];
      if (!target || isNonRelative(target)) continue;
      const dest = path.posix.normalize(path.posix.join(path.posix.dirname(f), target));
      if (!packed.has(dest) && ![...packed].some((p) => p.startsWith(`${dest}/`))) out.push(`${f}: link not packed -> ${dest}`);
    }
  }
  return out;
}

function main() {
  const packed = packedFiles();
  const entries = [...TIER1, ...walk('bin').filter((f) => f.endsWith('.js')), 'scripts/mcp-server.js', ...walk('scripts/hooks'),
    ...walk('hooks'), 'extensions/omp-hooks.ts', 'scripts/lib/secret-scan.js'];
  const { seen, missing } = closure(entries);
  const problems = [];

  for (const f of packed) if (FORBIDDEN.some((re) => re.test(f))) problems.push(`ships Tier 2 file: ${f}`);
  for (const f of seen) if (!packed.has(f) && !OPTIONAL.has(f)) problems.push(`needed but not packed: ${f}`);
  for (const f of missing) if (!OPTIONAL.has(f)) problems.push(`referenced but missing from the repo: ${f}`);

  problems.push(...dangling(packed));

  if (problems.length) {
    console.error(`package-contents: ${problems.length} problem(s)`);
    for (const p of problems.sort()) console.error(`  ${p}`);
    process.exit(1);
  }
  const shippedScripts = [...packed].filter((f) => f.startsWith('scripts/')).length;
  console.log(`package-contents: OK (${seen.size} files in the Tier 1 + CLI closure all ship; ${shippedScripts} scripts/ files packed, no Tier 2 tests)`);
}

main();
