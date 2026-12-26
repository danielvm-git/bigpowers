#!/usr/bin/env bash
# story: e50s03
# story: e50s04
# bigpowers doctor: clean fake HOME passes; a dangling skill link and a pi double channel fail
# with a fix line; a misplaced MCP adapter key warns without failing; --json is valid JSON.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FAILURES=0
fail() { echo "FAIL: $1"; FAILURES=$((FAILURES + 1)); }
doctor() { (cd "$TMP" && HOME="$TMP/home" bash "$REPO_ROOT/scripts/doctor.sh" "$@"); }

mkdir -p "$TMP/home"
doctor >/dev/null || fail "clean HOME reported a failure"
doctor --json | node -e 'const d=JSON.parse(require("fs").readFileSync(0,"utf8"));if(d.checks.length<4)process.exit(1)' \
  || fail "--json is not a JSON report with every check"

mkdir -p "$TMP/home/.claude/skills"
ln -s "$TMP/nowhere/survey-context" "$TMP/home/.claude/skills/survey-context"
set +e; out="$(doctor)"; rc=$?; set -e
[[ $rc -eq 1 ]] || fail "dangling skill link did not fail (rc=$rc)"
grep -q 'FAIL  claude-skill-links' <<<"$out" || fail "dangling link not named"
grep -q 'fix: Re-link' <<<"$out" || fail "no fix line for dangling link"
rm "$TMP/home/.claude/skills/survey-context"

mkdir -p "$TMP/home/.pi/agent/skills" "$TMP/bigpowers/skills/plan-work"
echo '{"packages":["npm:bigpowers"]}' > "$TMP/home/.pi/agent/settings.json"
ln -s "$TMP/bigpowers/skills/plan-work" "$TMP/home/.pi/agent/skills/plan-work"
set +e; out="$(doctor)"; rc=$?; set -e
[[ $rc -eq 1 ]] || fail "pi package + symlink channels did not fail (rc=$rc)"
grep -q 'FAIL  install-channels' <<<"$out" || fail "double pi channel not named"
rm -rf "$TMP/home/.pi"

mkdir -p "$TMP/home/.pi/agent"
echo '{"mcpServers":{"bigbase":{"url":"https://x","directTools":true}}}' > "$TMP/home/.pi/agent/mcp.json"
set +e; out="$(doctor)"; rc=$?; set -e
[[ $rc -eq 0 ]] || fail "misplaced MCP key should warn, not fail (rc=$rc)"
grep -q "WARN  mcp-placement" <<<"$out" || fail "misplaced directTools not reported"

[[ $FAILURES -eq 0 ]] || { printf '%s\n' "$out"; exit 1; }
echo "PASS: bigpowers doctor"
