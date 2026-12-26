#!/usr/bin/env bash
# story: e89s04
# One entrypoint runs every host check from a scratch HOME, so dev-machine
# leftovers cannot mask a defect (how #173 shipped broken with green local gates).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN="$REPO_ROOT/scripts/run-host-conformance.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
pass=0; fail=0
ok()  { printf 'ok   %s\n' "$1"; pass=$((pass + 1)); }
bad() { printf 'FAIL %s\n' "$1"; fail=$((fail + 1)); }

# T1 — the repo itself conforms.
if out=$(bash "$RUN" 2>&1); then ok "T1 repo passes host conformance"; else bad "T1 repo fails: $(echo "$out" | tail -5)"; fi

# T2 — a dirty developer HOME (a second pi install channel) cannot change the verdict.
mkdir -p "$WORK/dirty/.pi/agent/skills/leftover"
printf -- '---\nname: leftover\ndescription: x\n---\n' > "$WORK/dirty/.pi/agent/skills/leftover/SKILL.md"
if HOME="$WORK/dirty" bash "$RUN" >/dev/null 2>&1; then ok "T2 real HOME leftovers do not leak in"; else bad "T2 verdict depends on the caller's HOME"; fi

# T3 — the run really uses another HOME, and leaves the caller's HOME untouched.
before=$(find "$WORK/dirty" | sort | cksum)
out=$(HOME="$WORK/dirty" bash "$RUN" 2>&1 || true)
after=$(find "$WORK/dirty" | sort | cksum)
if [[ "$before" == "$after" ]] && grep -q 'scratch HOME' <<<"$out" && ! grep -q "$WORK/dirty" <<<"$out"; then
  ok "T3 runs from a scratch HOME, caller HOME untouched"
else bad "T3 scratch HOME not used"; fi

# T4 — #173 reintroduced as a fixture: duplicate frontmatter key must fail the run.
FIX="$WORK/fix"; mkdir -p "$FIX/skills/dup"
printf -- '---\nname: dup\ndescription: a\ndescription: b\n---\nbody\n' > "$FIX/skills/dup/SKILL.md"
if out=$(bash "$RUN" --root "$FIX" 2>&1); then bad "T4 duplicate-key skill passed"; elif ! grep -qi "dup" <<<"$out"; then bad "T4 failed for the wrong reason"; else ok "T4 duplicate frontmatter key fails the run"; fi

echo "$pass passed, $fail failed"; [[ $fail -eq 0 ]]
