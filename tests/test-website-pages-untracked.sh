#!/usr/bin/env bash
# story: BUG-2026-12-20-website-docs-drift-unchecked
# Contract: website/src/content/docs is built, never committed. website/scripts/prebuild.mjs writes
# it during every site build, so no page is tracked, CI does not claim to diff the tree, and the
# build regenerates it from a clean checkout.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PAGES="website/src/content/docs"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FAILURES=0
ok() { echo "ok  : $1"; }
bad() { echo "FAIL: $1"; FAILURES=$((FAILURES + 1)); }

# $1 = repo root. True when no page is tracked and a new page would be ignored.
pages_not_committed() {
  [ -z "$(git -C "$1" ls-files -- "$PAGES")" ] &&
    git -C "$1" check-ignore -q --no-index "$PAGES/skills/x.mdx"
}

# Anti-vacuity: a repo that ignores the tree but still tracks a page is the defect.
git init -q "$TMP/repo"
mkdir -p "$TMP/repo/$PAGES"
echo "website/src/content/" > "$TMP/repo/.gitignore"
pages_not_committed "$TMP/repo" && ok "an ignored, untracked tree passes" || bad "an ignored, untracked tree is rejected"
echo stale > "$TMP/repo/$PAGES/x.mdx"
git -C "$TMP/repo" add -f "$PAGES/x.mdx"
pages_not_committed "$TMP/repo" && bad "a tracked page is accepted" || ok "a tracked page is rejected"

if pages_not_committed "$REPO_ROOT"; then
  ok "no website page is tracked"
else
  bad "website pages are tracked or not ignored: $(git -C "$REPO_ROOT" ls-files -- "$PAGES" | wc -l) file(s)"
fi

WORKFLOW="$REPO_ROOT/.github/workflows/test-build-release.yml"
if grep -q "$PAGES" "$WORKFLOW"; then
  bad "CI lists $PAGES in a diff that sync-skills.sh never feeds"
else
  ok "CI does not claim to diff the website pages"
fi

# The site build must be the thing that writes the pages.
node -e 'process.exit(/npm run generate/.test(require(process.argv[1]).scripts.build) ? 0 : 1)' \
  "$REPO_ROOT/website/package.json" && ok "the site build runs the generator" || bad "website build skips prebuild.mjs"
grep -A4 'name: Build docs site' "$WORKFLOW" | grep -q 'npm run build' \
  && ok "CI builds the site with npm run build" || bad "CI does not run the site build"

# From a checkout without pages, the generator writes one page per skill.
SITE="$TMP/site"
mkdir -p "$SITE/website/scripts" "$SITE/specs"
cp "$REPO_ROOT/website/scripts/prebuild.mjs" "$SITE/website/scripts/"
cp "$REPO_ROOT/README.md" "$REPO_ROOT/SKILL-INDEX.md" "$SITE/"
cp -R "$REPO_ROOT/skills" "$REPO_ROOT/docs" "$SITE/"
cp -R "$REPO_ROOT/specs/adr" "$SITE/specs/"
node "$SITE/website/scripts/prebuild.mjs" > "$TMP/prebuild.log" 2>&1 || bad "prebuild failed: $(tail -1 "$TMP/prebuild.log")"
missing=0
for source in "$REPO_ROOT"/skills/*/SKILL.md; do
  [ -f "$SITE/$PAGES/skills/$(basename "$(dirname "$source")").mdx" ] || missing=$((missing + 1))
done
[ "$missing" -eq 0 ] && [ -f "$SITE/$PAGES/index.mdx" ] \
  && ok "prebuild writes every page from a clean checkout" || bad "prebuild left out $missing skill page(s) or the index"

[ "$FAILURES" -eq 0 ] || exit 1
echo "PASS: website pages are built, not committed"
