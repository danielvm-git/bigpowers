#!/usr/bin/env bash
# story: e96s01
# Tests for scripts/add-story-trailer.sh, through real commits in throwaway repositories.
set -uo pipefail

HOOK_SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/add-story-trailer.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
unset BIGPOWERS_STORY
fails=0

check() { # $1 label, $2 expected, $3 actual
  if [ "$2" = "$3" ]; then echo "  PASS $1"; else echo "  FAIL $1 (expected '$2', got '$3')"; fails=$((fails + 1)); fi
}

new_repo() { # $1 name, $2 branch, $3 active_story
  REPO="$TMP/$1"
  git init -q -b main "$REPO" && cd "$REPO" || exit 1
  git config user.email t@t && git config user.name t
  mkdir -p scripts specs && cp "$HOOK_SRC" scripts/
  printf 'active_story: %s\n' "$3" > specs/state.yaml
  git add . && git commit -q -m "chore: seed"
  git checkout -q -B "$2"
  bash scripts/add-story-trailer.sh --install >/dev/null
}

commit() { echo "$RANDOM$RANDOM" >> f && git add f && git commit -q -m "$1"; }
trailer() { git log -1 --format='%(trailers:key=Story,valueonly,separator=%x2C)'; }

new_repo one feat/x e01s01; commit "feat: a"
check "one active story in state.yaml" e01s01 "$(trailer)"
commit "$(printf 'feat: b\n\nStory: e01s01')"
check "trailer is not duplicated" e01s01 "$(trailer)"

new_repo branch feat/e02s03-thing null; commit "feat: a"
check "story from the branch name" e02s03 "$(trailer)"

new_repo none feat/x null; commit "feat: a"
check "no story leaves the message" "feat: a" "$(git log -1 --format=%B | sed '/^$/d')"

new_repo two feat/e02s03-thing e01s01; commit "feat: a"
check "two candidates leave the message" "" "$(trailer)"
BIGPOWERS_STORY=e09s09 commit "feat: b"
check "BIGPOWERS_STORY settles it" e09s09 "$(trailer)"

new_repo empty feat/e02s03-thing null; echo x > f; git add f
GIT_EDITOR=true git commit -q >/dev/null 2>&1
check "empty message still aborts" 1 "$(git rev-list --count HEAD)"

new_repo squash feat/e05s01-x null
commit "feat: a"; commit "feat: b"
git log --reverse --format='* %s%n%n%b' main..HEAD > "$TMP/github-body"
git checkout -q main && git merge -q --squash feat/e05s01-x >/dev/null && git commit -q -m "feat: squashed"
check "local squash on main keeps it" e05s01 "$(trailer)"
# GitHub's COMMIT_MESSAGES squash body: the last commit's trailer closes the message.
body="$(printf 'feat: squashed (#1)\n\n%s\n' "$(cat "$TMP/github-body")")"
check "GitHub squash body keeps it" e05s01 \
  "$(printf '%s\n' "$body" | git interpret-trailers --parse | sed -n 's/^Story: //p')"
check "no AI attribution added" 0 "$(git log --all --format=%B | grep -ci 'authored-by')"

new_repo other feat/x e01s01
printf '#!/bin/sh\nexit 0\n' > .git/hooks/commit-msg
bash scripts/add-story-trailer.sh --install >/dev/null 2>&1
check "an existing hook is not overwritten" 1 "$?"

[ "$fails" -eq 0 ] && { echo "add-story-trailer: all tests passed"; exit 0; }
echo "add-story-trailer: $fails failed"; exit 1
