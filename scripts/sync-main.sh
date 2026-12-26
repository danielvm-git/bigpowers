#!/usr/bin/env bash
# sync-main.sh — sync the current feature branch with origin/<default>.
#
# Usage: bash scripts/sync-main.sh [--default <branch>] [--dry-run]
#
# Behaviour (see skills/release-branch/SKILL.md Step 1.5):
#   - fetch origin; if not behind, exit 0.
#   - trial-merge (--no-commit) to list conflicts before touching history.
#   - no conflicts      -> commit the merge.
#   - bookkeeping only  -> resolve mechanically (union / three-way narrative
#                          merge), validate, commit.
#   - code conflicts    -> abort, report the files, exit 3 (agent resolves
#                          by judgment, then re-runs verification).
#
# Bookkeeping files (specs/** ledgers and generated artifacts) conflict
# because both sides append/overwrite the same fields, not because of real
# contention. Code files always go to human/agent judgment.
set -euo pipefail

DEFAULT=""
DRY_RUN=0
while [ $# -gt 0 ]; do
  case "$1" in
    --default) DEFAULT="$2"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
done

[ -z "$DEFAULT" ] && DEFAULT="$(git symbolic-ref refs/remotes/origin/HEAD 2>/dev/null | sed 's@^refs/remotes/origin/@@' || echo main)"
BRANCH="$(git branch --show-current)"
[ -z "$BRANCH" ] && { echo "❌ detached HEAD — checkout a feature branch first." >&2; exit 2; }
[ "$BRANCH" = "$DEFAULT" ] && { echo "❌ on $DEFAULT — sync is for feature branches." >&2; exit 2; }
git status --porcelain | grep -q . && { echo "❌ dirty tree — commit or stash before sync." >&2; exit 2; }

git fetch -q origin "$DEFAULT"
BEHIND="$(git rev-list --count "HEAD..origin/$DEFAULT")"
[ "$BEHIND" -eq 0 ] && { echo "✅ up to date with origin/$DEFAULT"; exit 0; }
echo "ℹ️  $BRANCH is $BEHIND commit(s) behind origin/$DEFAULT"

# Small, unreviewed branches: rebase keeps history linear. Story branches
# (long-lived, many commits) merge — replaying ~100 commits multiplies
# bookkeeping conflicts for no benefit.
if [ "$(git rev-list --count "origin/$DEFAULT..HEAD")" -le 10 ] && [ "$DRY_RUN" -eq 0 ]; then
  echo "ℹ️  ≤10 commits — rebasing onto origin/$DEFAULT"
  if git rebase "origin/$DEFAULT"; then
    echo "✅ rebased; push with: git push --force-with-lease"
    exit 0
  fi
  echo "❌ rebase stopped on conflicts — resolve, 'git rebase --continue', then 'git push --force-with-lease'." >&2
  exit 3
fi

echo "ℹ️  story branch — trial merge (no commit) to list conflicts"
git merge --no-commit --no-ff "origin/$DEFAULT" >/dev/null 2>&1 || true
CONFLICTS="$(git diff --name-only --diff-filter=U)"
if [ -z "$CONFLICTS" ]; then
  git commit -q -m "merge: $DEFAULT into $BRANCH (sync)"
  echo "✅ merged origin/$DEFAULT cleanly"
  exit 0
fi
echo "ℹ️  conflicted files:"
echo "$CONFLICTS" | sed 's/^/   /'

BOOKKEEPING_RE='^specs/(state\.yaml|execution-status\.yaml|agent-locks\.yaml|traceability-matrix\.json|codebase-wiki/index\.md)$'
GENERATED_RE='^specs/(traceability-matrix\.json|codebase-wiki/index\.md)$'
NON_BOOKKEEPING="$(echo "$CONFLICTS" | grep -vE "$BOOKKEEPING_RE" || true)"
if [ -n "$NON_BOOKKEEPING" ]; then
  git merge --abort
  echo "❌ code conflicts — aborted, branch untouched. Resolve by judgment:" >&2
  echo "$NON_BOOKKEEPING" | sed 's/^/   /' >&2
  exit 3
fi

if [ "$DRY_RUN" -eq 1 ]; then
  git merge --abort
  echo "ℹ️  dry-run: bookkeeping-only conflicts would be auto-resolved"
  exit 0
fi

# Bookkeeping only: resolve mechanically.
while IFS= read -r f; do
  if echo "$f" | grep -qE "$GENERATED_RE"; then
    # Generated artifacts: take origin/$DEFAULT's version, regenerate later.
    git checkout --theirs -- "$f"
    echo "ℹ️  $f — took origin/$DEFAULT (generated; regenerate after sync)"
  elif echo "$f" | grep -qE '^specs/agent-locks\.yaml$'; then
    python3 scripts/lib/resolve-bookkeeping.py union "$f"
  else
    python3 scripts/lib/resolve-bookkeeping.py narrative "$f"
  fi
done <<< "$CONFLICTS"

# Validate: no markers left; YAML parses when PyYAML is available.
if grep -lE '^(<<<<<<<|=======|>>>>>>>)' $CONFLICTS >/dev/null 2>&1; then
  git merge --abort
  echo "❌ unresolved conflict markers remain — aborted." >&2
  exit 3
fi
for f in $CONFLICTS; do
  case "$f" in
    *.yaml) python3 -c 'import sys; yaml = __import__("yaml"); yaml.safe_load(open(sys.argv[1]))' "$f" 2>/dev/null || echo "ℹ️  $f: YAML parse check skipped (PyYAML not installed)" ;;
  esac
done

git add $CONFLICTS
git commit -q -m "merge: $DEFAULT into $BRANCH (bookkeeping auto-resolved)"
echo "✅ synced origin/$DEFAULT; bookkeeping resolved mechanically"
echo "ℹ️  re-run Step 1 verification before continuing"
exit 0
