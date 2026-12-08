#!/usr/bin/env bash
# story: e45s14
# story: BUG-2026-12-08-tier1-scripts-need-python
# check-import-boundaries.sh — enforce specs/import-boundaries.json in CI
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
BOUNDARIES="$REPO_ROOT/specs/import-boundaries.json"

if [[ ! -f "$BOUNDARIES" ]]; then
  echo "FAIL: missing $BOUNDARIES"
  exit 1
fi

node - "$REPO_ROOT" "$BOUNDARIES" <<'JS'
const fs = require('fs');
const path = require('path');
const [root, rulesPath] = process.argv.slice(2);
const rules = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
const boundaries = rules.boundaries || [];

/** Python fnmatch semantics: `*` spans `/`, `?` is one char, `[...]` is a set. */
function globMatch(pattern, str) {
  let re = '';
  for (let i = 0; i < pattern.length; i += 1) {
    const c = pattern[i];
    if (c === '*') re += '.*';
    else if (c === '?') re += '.';
    else if (c === '[' && pattern.indexOf(']', i + 2) !== -1) {
      const end = pattern.indexOf(']', i + 2);
      let set = pattern.slice(i + 1, end).replace(/\\/g, '\\\\');
      if (set.startsWith('!')) set = `^${set.slice(1)}`;
      re += `[${set}]`;
      i = end;
    } else re += c.replace(/[.+^${}()|\\/\]]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, 's').test(str);
}

function shellFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return shellFiles(p);
    return e.name.endsWith('.sh') ? [p] : [];
  });
}

const SOURCE_RE = /^\s*(?:source|\.)\s+["']?([^"']+)["']?/;
const files = shellFiles(path.join(root, 'scripts'));
const violations = [];
for (const boundary of boundaries) {
  const allow = boundary.allow || [];
  const deny = boundary.deny || [];
  for (const sh of files) {
    const rel = path.relative(root, sh).split(path.sep).join('/');
    if (!globMatch(boundary.from, rel)) continue;
    for (const line of fs.readFileSync(sh, 'utf8').split(/\r?\n/)) {
      const m = SOURCE_RE.exec(line);
      if (!m || m[1].startsWith('$')) continue;
      const target = m[1];
      if (!target.startsWith('scripts/') && !target.startsWith('guard-git/')) {
        if (deny.some((d) => globMatch(d, target))) violations.push(`${rel}: forbidden source ${target}`);
        continue;
      }
      if (!allow.some((a) => globMatch(a, target))) {
        violations.push(`${rel}: source ${target} not in allowlist for ${boundary.from}`);
      }
    }
  }
}

if (violations.length) {
  console.log('IMPORT BOUNDARY FAIL:');
  for (const v of violations) console.log(`  ${v}`);
  process.exit(1);
}
console.log(`IMPORT BOUNDARIES OK (${boundaries.length} rules)`);
JS
