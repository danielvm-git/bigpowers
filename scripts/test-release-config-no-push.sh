#!/usr/bin/env bash
# story: BUG-2026-12-21-release-commit-blocked-by-required-checks
# The main ruleset requires green status checks and has no bypass for GitHub Actions, so a release
# that commits back to main is rejected (its commit has no checks). The release must publish
# without pushing a commit: no @semantic-release/git, no plugin that writes to the branch.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CONFIG="$REPO_ROOT/.releaserc.json"

pass_count=0
fail_count=0
ok() { echo "  PASS $1"; pass_count=$((pass_count + 1)); }
bad() { echo "  FAIL $1 ($2)"; fail_count=$((fail_count + 1)); }

# plugins <config>: one plugin name per line, for "name" and ["name", {options}] entries.
plugins() { jq -r '.plugins[] | if type == "array" then .[0] else . end' "$1"; }

# check_config <config>: the failures of one release config, one per line (none when it is safe).
check_config() {
  local config="$1" list
  if ! list="$(plugins "$config" 2>/dev/null)"; then echo "config does not parse"; return; fi
  # @semantic-release/git commits and pushes to the release branch; changelog only feeds that commit.
  for p in @semantic-release/git @semantic-release/changelog; do
    printf '%s\n' "$list" | grep -qx "$p" && echo "$p is configured"
  done
  # An exec step that runs git commit or git push writes to the branch the same way.
  jq -r '.plugins[] | select(type == "array") | .[1] | to_entries[]? | .value | strings' "$config" \
    | grep -qE 'git[[:space:]]+(commit|push)' && echo "an exec step commits or pushes"
  printf '%s\n' "$list" | grep -qx '@semantic-release/npm' || echo "@semantic-release/npm is missing"
  printf '%s\n' "$list" | grep -qx '@semantic-release/github' || echo "@semantic-release/github is missing"
  return 0
}

echo "=== the release does not push to main ==="
FAILURES="$(check_config "$CONFIG")"
if [ -z "$FAILURES" ]; then ok ".releaserc.json publishes without a commit to main"; else bad ".releaserc.json publishes without a commit to main" "$FAILURES"; fi

# Self-test: the check must catch the old config shape and an exec step that pushes.
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
cat > "$TMP/old.json" <<'JSON'
{"branches":["main"],"plugins":["@semantic-release/commit-analyzer","@semantic-release/npm",
 ["@semantic-release/git",{"assets":["package.json"]}],"@semantic-release/github"]}
JSON
cat > "$TMP/exec.json" <<'JSON'
{"branches":["main"],"plugins":["@semantic-release/npm",
 ["@semantic-release/exec",{"publishCmd":"git commit -am x && git push"}],"@semantic-release/github"]}
JSON
if check_config "$TMP/old.json" | grep -q "@semantic-release/git is configured"; then ok "the check catches @semantic-release/git"; else bad "the check catches @semantic-release/git" "not caught"; fi
if check_config "$TMP/exec.json" | grep -q "commits or pushes"; then ok "the check catches an exec step that pushes"; else bad "the check catches an exec step that pushes" "not caught"; fi

echo ""
echo "=== Summary: $pass_count passed, $fail_count failed ==="
[ "$fail_count" -eq 0 ]
