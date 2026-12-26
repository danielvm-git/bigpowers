#!/usr/bin/env bash
# story: BUG-2026-12-21-release-commit-blocked-by-required-checks
# story: BUG-2026-11-03-dev-dependency-advisories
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

# unused_plugins <package.json> <config>: installed release plugins the config never loads.
unused_plugins() {
  local p list
  list="$(plugins "$2")"
  while IFS= read -r p; do
    printf '%s\n' "$list" | grep -qx "$p" || echo "$p is installed but not configured"
  done < <(jq -r '.devDependencies | keys[] | select(startswith("@semantic-release/"))' "$1")
}

# node_mismatch <package-lock.json> <node major>: release packages whose engines reject that Node line.
# release.yml runs only after a merge, so no PR check would notice a toolchain that cannot start.
node_mismatch() {
  LOCK="$1" MAJOR="$2" node -e '
    const semver = require("semver");
    const pkgs = JSON.parse(require("fs").readFileSync(process.env.LOCK, "utf8")).packages;
    const found = Object.keys(pkgs).filter((k) => /^node_modules\/(@semantic-release\/[^/]+|semantic-release)$/.test(k));
    if (!found.length) console.log("no semantic-release package in the lockfile");
    for (const k of found) {
      const range = (pkgs[k].engines || {}).node;
      if (range && !semver.intersects(range, `${process.env.MAJOR}.x`)) console.log(`${k} needs node ${range}`);
    }'
}

echo "=== the release does not push to main ==="
FAILURES="$(check_config "$CONFIG")"
if [ -z "$FAILURES" ]; then ok ".releaserc.json publishes without a commit to main"; else bad ".releaserc.json publishes without a commit to main" "$FAILURES"; fi

cd "$REPO_ROOT" || exit 1
FAILURES="$(unused_plugins package.json "$CONFIG")"
if [ -z "$FAILURES" ]; then ok "every installed release plugin is configured"; else bad "every installed release plugin is configured" "$FAILURES"; fi

NODE_MAJOR="$(sed -nE "s/^[[:space:]]*node-version:[[:space:]]*['\"]?([0-9]+).*/\1/p" .github/workflows/release.yml | head -1)"
if FAILURES="$(node_mismatch package-lock.json "$NODE_MAJOR" 2>&1)" && [ -n "$NODE_MAJOR" ] && [ -z "$FAILURES" ]; then
  ok "the release toolchain supports the Node $NODE_MAJOR of release.yml"
else
  bad "the release toolchain supports the Node of release.yml" "node='$NODE_MAJOR' $FAILURES"
fi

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

echo '{"packages":{"node_modules/semantic-release":{"engines":{"node":">=26.13"}}}}' > "$TMP/lock.json"
if node_mismatch "$TMP/lock.json" 22 | grep -q "needs node >=26.13"; then ok "the check catches a toolchain too new for the release Node"; else bad "the check catches a toolchain too new for the release Node" "not caught"; fi

echo ""
echo "=== Summary: $pass_count passed, $fail_count failed ==="
[ "$fail_count" -eq 0 ]
