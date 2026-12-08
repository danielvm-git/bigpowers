#!/usr/bin/env bash
# story: BUG-2026-12-08-tier1-scripts-need-python
# golden-g09-yaml-roundtrip.sh — bp-yaml.js Lossless Round-Trip Self-Test (G-09)
#
# Proves bp-yaml.js `set` preserves structure it doesn't touch
# (BUG-2026-07-03-yaml-roundtrip-corruption bug class). Feeds `set` a fixture
# containing an epics[] list (nested dicts + a flow-style list) and a block
# scalar (`note: >`), changes one unrelated field, and asserts:
#   1. the file still parses as valid YAML afterward
#   2. the epics[] list still has the same length and nested keys
#   3. fields untouched by the `set` call keep their original values
#   4. the targeted field actually changed
#
# Usage: bash scripts/golden-g09-yaml-roundtrip.sh
# Exit 0: round trip is lossless
# Exit 1: round trip destroyed structure (corruption bug is back)

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/skill-common.sh"
resolve_repo_root

RED='\033[0;31m'
GREEN='\033[0;32m'
NC='\033[0m'

FIXTURE="$REPO_ROOT/specs/verifications/fixtures/yaml-roundtrip/sample.yaml"
TOOL="$REPO_ROOT/scripts/lib/bp-yaml.js"

echo "=== G-09: bp-yaml.js Lossless Round-Trip Self-Test ==="

if [[ ! -f "$FIXTURE" ]]; then
  echo "ERROR: fixture not found: $FIXTURE"
  exit 1
fi

WORKDIR="$(mktemp -d)"
trap 'rm -rf "$WORKDIR"' EXIT
cp "$FIXTURE" "$WORKDIR/sample.yaml"

node "$TOOL" set "$WORKDIR/sample.yaml" release.version "9.9.9-test"

set +e
RESULT="$(cd "$REPO_ROOT" && node -e '
const fs = require("fs");
const yaml = require("js-yaml");
let d;
try {
  d = yaml.load(fs.readFileSync(process.argv[1], "utf8"));
} catch (e) {
  console.log("FAIL: file no longer parses as YAML:", String(e.message).split("\n")[0]);
  process.exit(1);
}
const errors = [];
const rel = d.release || {};
if (rel.version !== "9.9.9-test") errors.push("targeted field release.version was not updated");
const epics = d.epics;
if (!Array.isArray(epics) || epics.length !== 2) {
  errors.push(`epics[] list destroyed: expected 2 items, got ${JSON.stringify(epics)}`);
} else {
  if (epics[0].id !== "e19" || epics[0].wsjf !== 4.7) errors.push("epics[0] fields not preserved");
  if (typeof epics[0].note !== "string" || !epics[0].note.includes("Delivered"))
    errors.push("epics[0].note (block scalar) not preserved");
  if (epics[1].id !== "e40" || JSON.stringify(epics[1].depends_on) !== JSON.stringify(["e39", "e28"]))
    errors.push("epics[1] fields (incl. flow-style list) not preserved");
}
if (rel.codename !== "Deepening") errors.push("release.codename (untouched sibling field) not preserved");
if (d.bigpowers_version !== "2.58.7") errors.push("bigpowers_version (untouched top-level field) not preserved");
if (errors.length) { errors.forEach((e) => console.log("FAIL:", e)); process.exit(1); }
console.log("OK: round trip is lossless");
' "$WORKDIR/sample.yaml")"
EXIT=$?
set -e

echo "$RESULT"

if [[ $EXIT -eq 0 ]]; then
  echo -e "${GREEN}PASS${NC} bp-yaml.js round trip is lossless"
  echo "G-09: PASS"
  exit 0
else
  echo -e "${RED}FAIL${NC} bp-yaml.js round trip destroyed structure"
  echo "G-09: FAIL — same bug class as BUG-2026-07-03-yaml-roundtrip-corruption"
  exit 1
fi
