#!/usr/bin/env bash
# story: e52s03
# generate-mcp-config: the committed .mcp.json matches the profile; a profile change shows as drift
# under --check and is written without it; adapter keys go to .pi/mcp-adapter.json, never pi's
# mcp.json; a profile with settings:, an unknown host or a ${VAR} without a default is refused.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GEN="$REPO_ROOT/scripts/generate-mcp-config.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FAILURES=0
fail() { echo "FAIL: $1"; FAILURES=$((FAILURES + 1)); }

bash "$GEN" --check >/dev/null || fail "committed .mcp.json drifts from .bigpowers/mcp.profile.yaml"

mkdir -p "$TMP/.bigpowers"
write_profile() { printf 'version: 1\nservers:\n%s\n' "$1" > "$TMP/.bigpowers/mcp.profile.yaml"; }
gen() { bash "$GEN" --root "$TMP" "$@"; }

write_profile '  demo:
    command: node
    args: ["${OMP_PLUGIN_ROOT:-.}/x.js"]
    hosts: [claude]
    adapter: {directTools: true}'
gen --check >/dev/null 2>&1 && fail "--check passed with no .mcp.json written yet"
gen >/dev/null || fail "generator refused a valid profile"
node -e 'const j=require(process.argv[1]);if(!j.mcpServers.demo||j.mcpServers.demo.hosts)process.exit(1)' "$TMP/.mcp.json" \
  || fail ".mcp.json lacks the server or leaks profile-only keys"
node -e 'const j=require(process.argv[1]);if(j.mcpServers.demo.directTools!==true)process.exit(1)' "$TMP/.pi/mcp-adapter.json" \
  || fail "adapter keys not written to .pi/mcp-adapter.json"
[[ ! -e "$TMP/.pi/mcp.json" ]] || fail "generator wrote pi's own mcp.json"
gen --check >/dev/null || fail "--check reports drift right after generating"

refuse() { write_profile "$2"; gen >/dev/null 2>&1 && fail "accepted $1" || echo "ok  : refuses $1"; }
refuse "a settings: key" '  demo:
    command: node
    hosts: [claude]
settings: {projectServers: allow}'
refuse "an unknown host" '  demo:
    command: node
    hosts: [vscode]'
refuse "a \${VAR} without a default" '  demo:
    command: node
    args: ["${OMP_PLUGIN_ROOT}/x.js"]
    hosts: [omp]'

[[ $FAILURES -eq 0 ]] || exit 1
echo "PASS: generate-mcp-config"
