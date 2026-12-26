#!/usr/bin/env bash
# story: e89s07
# check-host-commands.sh [--root DIR] — pi merges slash-command providers without deduplicating
# by name. When the package declares prompt templates (pi.prompts), a pi extension must not also
# call pi.registerCommand, or every command shows twice (#121). Issue #213.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROOT="$REPO_ROOT"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --root) ROOT="$(cd "${2:?--root needs a directory}" && pwd)"; shift 2 ;;
    *) echo "check-host-commands: unknown argument: $1" >&2; exit 2 ;;
  esac
done

CHECK_ROOT="$ROOT" node - <<'NODE'
const fs = require('fs'), path = require('path');
const root = process.env.CHECK_ROOT;
let pkg;
try { pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); } catch { console.error('check-host-commands: package.json unreadable'); process.exit(1); }
const prompts = (pkg.pi && pkg.pi.prompts) || [];
const problems = [];
if (prompts.length) {
  for (const ext of (pkg.pi && pkg.pi.extensions) || []) {
    const f = path.join(root, ext);
    if (fs.existsSync(f) && /\bpi\.registerCommand\s*\(/.test(fs.readFileSync(f, 'utf8'))) {
      problems.push(`${ext} calls pi.registerCommand while pi.prompts already supplies the slash commands: every command appears twice (#121)`);
    }
  }
}
if (problems.length) { console.error(`check-host-commands: ${problems.length} problem(s)`); problems.forEach((p) => console.error(`  ${p}`)); process.exit(1); }
console.log(`check-host-commands: OK (${prompts.length} prompt template root, no duplicate command providers)`);
NODE
