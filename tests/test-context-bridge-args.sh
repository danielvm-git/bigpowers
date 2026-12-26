#!/usr/bin/env bash
# story: e37s05
# BUG-2026-12-19-wire-context-mode-arg-shift (#257)
# Every `wire_context_mode config-bridge` call must pass the empty `file` slot, so the
# bridge file and key land in their own positions. One argument short shifts them all.
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pass=0; fail=0
ok()  { printf 'ok   %s\n' "$1"; pass=$((pass + 1)); }
bad() { printf 'FAIL %s\n' "$1"; fail=$((fail + 1)); }

# T1 — static: second argument of every config-bridge call is the empty file slot ""
bad_sites=$(grep -rnE 'wire_context_mode +config-bridge' "$REPO_ROOT/scripts" \
  | grep -vE 'wire_context_mode +config-bridge +""( |$)' || true)
if [[ -z "$bad_sites" ]]; then ok "T1 all config-bridge call sites pass the empty file slot"
else bad "T1 call sites missing the file slot:"; echo "$bad_sites"; fi

# T2 — behaviour: the Hermes/Codex call shape writes the bridge file and no stray file in cwd
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
( cd "$work" && source "$REPO_ROOT/scripts/lib/context-wire.sh" \
  && wire_context_mode config-bridge "" "$work/cfg/config.yaml" "instructions" "AGENTS.md" )
if [[ "$(cat "$work/cfg/config.yaml" 2>/dev/null)" == "instructions: AGENTS.md" ]] && [[ ! -e "$work/instructions" ]]; then
  ok "T2 bridge written to config file, no stray ./instructions"
else bad "T2 wrong bridge output (stray: $(ls "$work"))"; fi

echo "$pass passed, $fail failed"; [[ $fail -eq 0 ]]
