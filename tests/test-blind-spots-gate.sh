#!/usr/bin/env bash
# story: e95s02
# test-blind-spots-gate.sh — a new traceability blind spot fails CI.
#
# BUG-2026-12-28-new-blind-spot-passes-ci: CI ran tests/test-blind-spots-status.sh, which tests the
# scanner on a fixture, and never ran scripts/check-blind-spots.sh on the repository. A done story with no
# verify evidence and no baseline entry passed CI. This test checks the wiring and then runs the real scan on
# a fresh clone: clean, it must pass; with a new done story that has no evidence, it must fail and name it.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GATES="$REPO_ROOT/scripts/lib/golden-suite-gates.sh"
WORKFLOW="$REPO_ROOT/.github/workflows/test-build-release.yml"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
pass=0; fail=0
ok()  { printf 'ok   %s\n' "$1"; pass=$((pass + 1)); }
bad() { printf 'FAIL %s\n' "$1"; fail=$((fail + 1)); }

# T1 — the golden suite runs the repository scan, not only the scanner's own test.
if grep -Eq '^[[:space:]]*"[a-z0-9-]+:bash scripts/check-blind-spots\.sh:' "$GATES"; then
  ok "T1 the golden suite registers a gate that runs scripts/check-blind-spots.sh"
else
  bad "T1 no golden-suite gate runs scripts/check-blind-spots.sh (only tests/test-blind-spots-status.sh does)"
fi

# T2 — CI runs the golden suite.
if grep -q 'scripts/run-verification-gates.sh' "$WORKFLOW"; then
  ok "T2 CI runs scripts/run-verification-gates.sh"
else
  bad "T2 CI does not run scripts/run-verification-gates.sh"
fi

# A fresh clone: what CI sees. The scan must not depend on files only a maintainer machine has.
CLONE="$TMP/clone"
git clone -q --no-hardlinks "$REPO_ROOT" "$CLONE" 2>/dev/null
[[ -d "$REPO_ROOT/node_modules" ]] && ln -s "$REPO_ROOT/node_modules" "$CLONE/node_modules"

scan() { (cd "$CLONE" && bash scripts/check-blind-spots.sh 2>&1) ; }

# T3 — clean clone: no HIGH finding that is not in the baseline.
rc=0; out="$(scan)" || rc=$?
if [[ $rc -eq 0 ]]; then ok "T3 a fresh clone has no new HIGH blind spot"; else bad "T3 a fresh clone fails the scan (exit $rc): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi

# T4 — a new done story with no verify evidence and no baseline entry fails, and the output names it.
python3 - "$CLONE/specs/execution-status.yaml" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
marker = "\nstories:\n"
assert marker in s, "execution-status.yaml has no stories: map"
s = s.replace(marker, marker + "  e99s99:\n    status: done\n    title: A done story with no evidence\n    epic: e99\n", 1)
open(p, "w").write(s)
PY
rc=0; out="$(scan)" || rc=$?
if [[ $rc -eq 1 ]] && grep -q 'e99s99' <<<"$out"; then
  ok "T4 a new done story with no evidence fails the scan and is named"
else
  bad "T4 new done story: exit $rc (want 1), names it: $(grep -c e99s99 <<<"$out")"
fi

printf '\n%s\n' "$( [ "$fail" -eq 0 ] && echo "PASS: $pass/$((pass + fail)) blind-spot gate checks" || echo "FAIL: $fail of $((pass + fail)) checks" )"
[ "$fail" -eq 0 ] || exit 1
