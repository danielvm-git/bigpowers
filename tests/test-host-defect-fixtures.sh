#!/usr/bin/env bash
# story: e89s07
# #213 acceptance: run-host-conformance.sh fails on each historical defect, reintroduced as a
# fixture. Each fixture is the base tree plus one overlay, and the base tree must pass, so a
# failure can only come from the defect (#173 is covered by test-run-host-conformance.sh T4).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN="$REPO_ROOT/scripts/run-host-conformance.sh"
FX="$REPO_ROOT/tests/fixtures/host-defects"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
pass=0; fail=0
ok()  { printf 'ok   %s\n' "$1"; pass=$((pass + 1)); }
bad() { printf 'FAIL %s\n' "$1"; fail=$((fail + 1)); }

# tree <name> [overlay] — copy the base tree, then lay the defect overlay over it.
tree() {
  local d="$WORK/$1"; cp -R "$FX/base" "$d"
  [[ -n "${2:-}" ]] && cp -R "$FX/defects/$2/." "$d/"
  rm -rf "$d/seed-home"
  echo "$d"
}

# expect_fail <label> <needle> <args...> — the run must fail and name the defect.
expect_fail() {
  local label="$1" needle="$2" out; shift 2
  if out=$(bash "$RUN" "$@" 2>&1); then bad "$label passed"
  elif grep -qi "$needle" <<<"$out"; then ok "$label"
  else bad "$label failed for the wrong reason: $(echo "$out" | tail -4)"; fi
}

# T1 — control: the base tree conforms.
if out=$(bash "$RUN" --root "$(tree control)" 2>&1); then ok "T1 base fixture conforms"; else bad "T1 base fixture fails: $(echo "$out" | tail -5)"; fi

# T2 — #121: an extension that registers commands the prompt templates already provide.
expect_fail "T2 #121 duplicate slash commands" "registerCommand" --root "$(tree d121 121)"

# T3 — #123: a VS Code-only cwd placeholder, and an undeclared runtime dependency.
expect_fail "T3 #123 workspaceFolder cwd" "workspaceFolder" --root "$(tree d123w 123-workspace)"
expect_fail "T4 #123 unhoisted runtime dependency" "modelcontextprotocol" --root "$(tree d123d 123-deps)"

# T5 — #208: two install channels own pi in the seeded HOME.
expect_fail "T5 #208 two install channels" "pick one" --root "$(tree d208)" --seed-home "$FX/defects/208/seed-home"

echo "$pass passed, $fail failed"; [[ $fail -eq 0 ]]
