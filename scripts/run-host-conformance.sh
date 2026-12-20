#!/usr/bin/env bash
# story: e89s04
# run-host-conformance.sh — one command that runs every host-conformance check from a scratch HOME.
# Dev-machine leftovers (a second install channel, stale symlinks) must not mask a defect: that
# is how #173 shipped broken while local gates stayed green. Issue #213.
#
# Usage: bash scripts/run-host-conformance.sh [--root DIR] [--seed-home DIR]
#   --root DIR  check another tree (fixtures). Only the tree-level checks run; the repo's own
#               regression tests apply to the repo itself.
#   --seed-home DIR  copy DIR into the scratch HOME first, to reproduce an install state (#208).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROOT="$REPO_ROOT"
SEED_HOME=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --root) ROOT="$(cd "${2:?--root needs a directory}" && pwd)"; shift 2 ;;
    --seed-home) SEED_HOME="$(cd "${2:?--seed-home needs a directory}" && pwd)"; shift 2 ;;
    *) echo "run-host-conformance: unknown argument: $1" >&2; exit 2 ;;
  esac
done

SCRATCH="$(mktemp -d)"
trap 'rm -rf "$SCRATCH"' EXIT
export HOME="$SCRATCH/home"
mkdir -p "$HOME"
[[ -z "$SEED_HOME" ]] || cp -R "$SEED_HOME/." "$HOME/"
unset PI_CODING_AGENT_DIR XDG_CONFIG_HOME XDG_DATA_HOME CLAUDE_CONFIG_DIR 2>/dev/null || true
echo "host-conformance: scratch HOME in use (caller HOME hidden)"

failed=0
check() {
  local name="$1"; shift
  if out=$("$@" 2>&1); then printf 'ok   %s\n' "$name"
  else printf 'FAIL %s\n%s\n' "$name" "$(printf '%s\n' "$out" | sed 's/^/     /' | tail -15)"; failed=$((failed + 1)); fi
}

# pi parses every SKILL.md with its own YAML parser; cover sources and the generated payload.
check "skill frontmatter parses (pi rules R1-R5)" bash -c "cd '$ROOT' && node '$REPO_ROOT/scripts/validate-skill-yaml.js'"
# pi merges command providers without deduplicating: prompt templates and extension commands collide (#121).
check "no duplicate slash-command providers" bash "$REPO_ROOT/scripts/check-host-commands.sh" --root "$ROOT"
# The shipped MCP config and the built server's imports, as hosts spawn them (e89s06).
check "MCP config and runtime dependencies" bash "$REPO_ROOT/scripts/check-host-mcp.sh" --root "$ROOT"
# A clean HOME must have no install channel and so no collisions.
check "single install channel" bash "$REPO_ROOT/scripts/verify-distribution.sh" --strict

if [[ "$ROOT" == "$REPO_ROOT" ]]; then
  # A real install into the scratch HOME, then the shape each host documents (e89s05).
  # Installs from a scratch cwd too, so a stray file written to cwd cannot hide in the repo (#257).
  mkdir -p "$SCRATCH/cwd"
  check "fresh install matches each host's documented shape" bash -c \
    "cd '$SCRATCH/cwd' && bash '$REPO_ROOT/scripts/install.sh' >/dev/null && test -z \"\$(ls -A '$SCRATCH/cwd')\" && bash '$REPO_ROOT/scripts/check-host-artifacts.sh' '$HOME'"
  check "MCP server starts under each host's spawn rules" node "$REPO_ROOT/scripts/mcp-smoke.ts"
  for t in test-skill-frontmatter-strict test-render-assets test-render-targets-not-discoverable \
           test-verify-distribution test-install-manifest test-host-artifacts test-host-mcp test-host-defect-fixtures; do
    check "$t" bash "$REPO_ROOT/tests/$t.sh"
  done
fi

if [[ $failed -gt 0 ]]; then echo "host-conformance: $failed check(s) failed" >&2; exit 1; fi
echo "host-conformance: OK"
