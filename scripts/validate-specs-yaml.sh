#!/usr/bin/env bash
# story: BUG-2026-12-08-tier1-scripts-need-python
# validate-specs-yaml.sh — real-parse gate + required keys for state,
# release-plan, execution-status.
#
# BUG-2026-07-03-validate-specs-no-real-parser: this validator used to only
# grep for key strings, so a structurally flattened/corrupt YAML file that
# still contained those strings passed vacuously. It really parses every
# specs/**/*.yaml first, and runs the required-key checks against the
# *parsed* objects, not against grep. Node only (scripts/lib/bp-yaml.js).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

SPECS="${1:-$REPO_ROOT/specs}"

node - "$SCRIPT_DIR/lib/bp-yaml.js" "$SPECS" <<'JS'
const fs = require('fs');
const path = require('path');
const { loadFile } = require(process.argv[2]);
const specs = process.argv[3];

function yamlFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return yamlFiles(p);
    return e.isFile() && e.name.endsWith('.yaml') ? [p] : [];
  }).sort();
}

// ── Phase 1: real parse pass — every specs/**/*.yaml must be valid YAML ──────
// Test fixtures (specs/verifications/fixtures/) hold deliberately-broken YAML
// for the G-07/G-08 negative-path checks: skip them in a real specs/ tree, but
// still validate them when a fixture dir is itself the target.
const fixtures = path.join('verifications', 'fixtures') + path.sep;
const bad = [];
for (const f of yamlFiles(specs)) {
  if (path.relative(specs, f).startsWith(fixtures)) continue;
  try { loadFile(f); } catch (err) { bad.push(`PARSE ERROR: ${err.message.replace(/: PARSE ERROR: /, ': ')}`); }
}
if (bad.length) {
  console.log(bad.join('\n'));
  console.log('validate-specs-yaml: FAIL — one or more specs/**/*.yaml files are not valid YAML');
  process.exit(1);
}

// ── Phase 2: required-key checks against the parsed objects, not grep ────────
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const checks = [
  ['state.yaml', (d) => 'active_flow' in d && (d.active_flow === null || typeof d.active_flow === 'string'), 'missing or invalid active_flow'],
  ['release-plan.yaml', (d) => isObj(d.release), 'missing release block'],
  ['release-plan.yaml', (d) => isObj(d.release) && 'version' in d.release, 'missing release.version'],
  ['release-plan.yaml', (d) => Array.isArray(d.epics) && d.epics.length > 0, 'missing epics list'],
  ['execution-status.yaml', (d) => isObj(d.development_status), 'missing development_status'],
];
let err = 0;
for (const [name, check, msg] of checks) {
  const file = path.join(specs, name);
  if (!fs.existsSync(file)) { console.log(`missing: ${file}`); err = 1; continue; }
  if (!check(loadFile(file) || {})) { console.log(`${file}: ${msg}`); err = 1; }
}

// ── Phase 3: every epic's `file` reference must exist ─────────────────────────
const plan = path.join(specs, 'release-plan.yaml');
if (fs.existsSync(plan)) {
  for (const epic of loadFile(plan).epics || []) {
    if (!isObj(epic) || !epic.file) continue;
    const target = path.join(specs, epic.file);
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
      console.log(`release-plan: missing epic file ${target}`);
      err = 1;
    }
  }
}

if (err) process.exit(1);
console.log('validate-specs-yaml: OK');
JS
