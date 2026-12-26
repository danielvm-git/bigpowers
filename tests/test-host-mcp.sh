#!/usr/bin/env bash
# story: e89s06
# MCP conformance: the shipped .mcp.json and the built server must start the way hosts spawn
# them. Fixture trees reintroduce the defects hosts reported (#123 and the host warnings of #213).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CHECK="$REPO_ROOT/scripts/check-host-mcp.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
pass=0; fail=0
ok()  { printf 'ok   %s\n' "$1"; pass=$((pass + 1)); }
bad() { printf 'FAIL %s\n' "$1"; fail=$((fail + 1)); }

# T1 — the repo conforms.
if out=$(bash "$CHECK" 2>&1); then ok "T1 repo MCP config conforms"; else bad "T1 repo fails: $(echo "$out" | tail -4)"; fi

# fixture <name> <mcp.json> [dependencies-json] [import-line] — a minimal installed tree.
fixture() {
  local d="$WORK/$1"; mkdir -p "$d/bigpowers-mcp/build"
  printf '%s\n' "$2" > "$d/.mcp.json"
  printf '{"name":"fx","version":"1.0.0","dependencies":%s}\n' "${3:-{\}}" > "$d/package.json"
  printf '%s\n' "${4:-console.log("ok");}" > "$d/bigpowers-mcp/build/index.js"
  echo "$d"
}
GOOD='{"mcpServers":{"bigpowers-mcp":{"command":"node","args":["${OMP_PLUGIN_ROOT:-.}/bigpowers-mcp/build/index.js"],"cwd":"${OMP_PLUGIN_ROOT:-.}"}}}'

# expect_fail <label> <needle> <dir>
expect_fail() {
  local out
  if out=$(bash "$CHECK" --root "$3" 2>&1); then bad "$1 passed"
  elif grep -qi "$2" <<<"$out"; then ok "$1"; else bad "$1 failed for the wrong reason: $(echo "$out" | tail -3)"; fi
}

# T2 — a minimal good tree passes (the fixtures are not failing for an unrelated reason).
if bash "$CHECK" --root "$(fixture good "$GOOD")" >/dev/null 2>&1; then ok "T2 minimal good fixture passes"; else bad "T2 good fixture fails"; fi

# T3 — #123: a VS Code-only placeholder.
expect_fail "T3 workspaceFolder placeholder" "workspaceFolder" \
  "$(fixture ws '{"mcpServers":{"bigpowers-mcp":{"command":"node","args":["bigpowers-mcp/build/index.js"],"cwd":"${workspaceFolder}"}}}')"

# T4 — #168: an env reference with no default spawns a literal path on hosts that do not set it.
expect_fail "T4 env reference without default" "default" \
  "$(fixture nodef '{"mcpServers":{"bigpowers-mcp":{"command":"node","args":["${OMP_PLUGIN_ROOT}/bigpowers-mcp/build/index.js"]}}}')"

# T5 — #123: a runtime import that the root package does not declare.
expect_fail "T5 undeclared runtime dependency" "left-pad" \
  "$(fixture dep "$GOOD" '{}' 'import pad from "left-pad";')"

# T6 — the entry the config points to must exist.
d=$(fixture noentry "$GOOD"); rm "$d/bigpowers-mcp/build/index.js"
expect_fail "T6 missing server entry" "index.js" "$d"

# T7 — keys hosts report as "Ignored settings".
expect_fail "T7 ignored setting" "ignored" \
  "$(fixture ign '{"mcpServers":{"bigpowers-mcp":{"command":"node","args":["./bigpowers-mcp/build/index.js"],"startup":"lazy"}}}')"

echo "$pass passed, $fail failed"; [[ $fail -eq 0 ]]
