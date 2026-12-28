#!/usr/bin/env bash
# story: e96s01
# add-story-trailer.sh — commit-msg hook: adds `Story: <id>` so nobody has to type it.
#
# Usage:
#   add-story-trailer.sh <commit-msg-file>   # what the hook runs
#   add-story-trailer.sh --install           # once per clone; worktrees share the hook
#   add-story-trailer.sh --story             # print the active story id, or nothing
#
# The active story is BIGPOWERS_STORY when set. Otherwise it is the single id found in
# specs/state.yaml (active_story) and the branch name. A `git merge --squash` takes the id
# from the commits being squashed. No id, or two different ids: the message stays as it is.
# This hook never blocks a commit.
set -euo pipefail

ID_REGEX='e[0-9]+s[0-9]+'
MARKER='# bigpowers:add-story-trailer'

single() { # stdin: ids, one per line -> prints it only when exactly one is distinct
  local ids
  ids="$(sort -u | sed '/^$/d')"
  [ -n "$ids" ] && [ "$(printf '%s\n' "$ids" | wc -l | tr -d ' ')" = 1 ] && printf '%s\n' "$ids"
  return 0
}

squash_ids() { # ids of the commits behind a `git merge --squash`
  local file
  file="$(git rev-parse --git-path SQUASH_MSG)"
  [ -f "$file" ] || return 0
  sed -nE "s/^[[:space:]]*Story:[[:space:]]*($ID_REGEX)[[:space:]]*\$/\1/p" "$file"
}

context_ids() {
  local top branch
  top="$(git rev-parse --show-toplevel)"
  if [ -f "$top/specs/state.yaml" ]; then
    sed -nE "s/^active_story:[[:space:]]*[\"']?($ID_REGEX)[\"']?([[:space:]].*)?\$/\1/p" "$top/specs/state.yaml"
  fi
  branch="$(git symbolic-ref --quiet --short HEAD || true)"
  printf '%s\n' "$branch" | grep -oE "$ID_REGEX" || true
}

active_story() {
  if [ -n "${BIGPOWERS_STORY:-}" ]; then
    printf '%s\n' "$BIGPOWERS_STORY" | grep -xE "$ID_REGEX" || true
    return 0
  fi
  local squashed
  squashed="$(squash_ids)"
  if [ -n "$squashed" ]; then
    printf '%s\n' "$squashed" | single
  else
    context_ids | single
  fi
}

install_hook() {
  local dir hook
  dir="$(git rev-parse --git-path hooks)"
  hook="$dir/commit-msg"
  if [ -e "$hook" ] && ! grep -qF "$MARKER" "$hook"; then
    echo "add-story-trailer: $hook already exists and is not ours; add this line to it:" >&2
    echo '  bash "$(git rev-parse --show-toplevel)/scripts/add-story-trailer.sh" "$1" || true' >&2
    return 1
  fi
  mkdir -p "$dir"
  cat > "$hook" <<HOOK
#!/bin/sh
$MARKER
script="\$(git rev-parse --show-toplevel)/scripts/add-story-trailer.sh"
[ -f "\$script" ] && bash "\$script" "\$1"
exit 0
HOOK
  chmod +x "$hook"
  echo "add-story-trailer: installed $hook"
}

add_trailer() {
  local msg="$1" story
  [ -f "$msg" ] || return 0
  # An empty message must stay empty, so git still aborts the commit.
  [ -n "$(git stripspace --strip-comments < "$msg")" ] || return 0
  [ ! -e "$(git rev-parse --git-path MERGE_HEAD)" ] || return 0
  story="$(active_story)"
  [ -n "$story" ] || return 0
  git interpret-trailers --in-place --if-exists doNothing --trailer "Story: $story" "$msg"
}

case "${1:-}" in
  --install) install_hook ;;
  --story) active_story ;;
  "") sed -n '3,14p' "${BASH_SOURCE[0]}" >&2; exit 64 ;;
  *) add_trailer "$1" || echo "add-story-trailer: no trailer added" >&2 ;;
esac
