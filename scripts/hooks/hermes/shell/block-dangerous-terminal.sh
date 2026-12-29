#!/usr/bin/env bash
# story: e61s01 e95s01
# Hermes shell hook template — blocks dangerous terminal commands on pre_tool_call with the SAME
# judge as hooks/pre-tool-use.sh (scripts/lib/git-argv.js), so every host reaches one verdict.
# Reads JSON event on stdin; emits {"decision":"block","reason":"..."} to block.
#
# The judge is found, in order, through:
#   1. BIGPOWERS_GIT_ARGV   path of scripts/lib/git-argv.js
#   2. BIGPOWERS_ROOT       a bigpowers checkout or installed package
#   3. the checkout above this file (an installed symlink resolves back into it)
#   4. the `bigpowers` command on PATH (npm install -g bigpowers)
# A copy in a user project has only 1, 2 or 4. When the judge or node is missing the command
# is BLOCKED and the reason says how to fix it: allowing what cannot be judged is the bug.
set -euo pipefail

block() { # <reason>
  local reason="BLOCKED: $1"
  if command -v jq >/dev/null 2>&1; then
    jq -nc --arg reason "$reason" '{decision: "block", reason: $reason}'
  else
    printf '{"decision":"block","reason":"%s"}\n' "${reason//\"/\'}"
  fi
  exit 0
}

resolve_link() { # <path> -> the path with symlinks followed
  local p="$1" t
  while [[ -L "$p" ]]; do
    t="$(readlink "$p")"
    if [[ "$t" = /* ]]; then p="$t"; else p="$(dirname "$p")/$t"; fi
  done
  printf '%s' "$p"
}

find_judge() {
  local dir bp
  if [[ -n "${BIGPOWERS_GIT_ARGV:-}" ]]; then
    [[ -f "$BIGPOWERS_GIT_ARGV" ]] && printf '%s' "$BIGPOWERS_GIT_ARGV"
    return
  fi
  if [[ -n "${BIGPOWERS_ROOT:-}" && -f "$BIGPOWERS_ROOT/scripts/lib/git-argv.js" ]]; then
    printf '%s' "$BIGPOWERS_ROOT/scripts/lib/git-argv.js"; return
  fi
  dir="$(cd "$(dirname "$(resolve_link "${BASH_SOURCE[0]}")")" && pwd -P)"
  while [[ "$dir" != "/" ]]; do
    if [[ -f "$dir/scripts/lib/git-argv.js" ]]; then printf '%s' "$dir/scripts/lib/git-argv.js"; return; fi
    dir="$(dirname "$dir")"
  done
  bp="$(command -v bigpowers 2>/dev/null || true)"
  if [[ -n "$bp" ]]; then
    bp="$(resolve_link "$bp")"
    dir="$(cd "$(dirname "$bp")/.." 2>/dev/null && pwd -P || true)"
    if [[ -n "$dir" && -f "$dir/scripts/lib/git-argv.js" ]]; then printf '%s' "$dir/scripts/lib/git-argv.js"; return; fi
  fi
}

INPUT=$(cat)
if ! command -v jq >/dev/null 2>&1; then
  case "$INPUT" in
    *'"command"'*|*'"cmd"'*) block "the bigpowers guard needs jq to read this command. Install jq." ;;
  esac
  exit 0
fi
TOOL=$(echo "$INPUT" | jq -r '.tool_name // empty')
CMD=$(echo "$INPUT" | jq -r '.tool_input.command // .tool_input.cmd // empty')
CWD=$(echo "$INPUT" | jq -r '.cwd // .tool_input.cwd // empty')

if [[ "$TOOL" != "terminal" || -z "$CMD" ]]; then
  exit 0
fi

# Not a git rule, and no judge needed: kept from the earlier template.
case "$CMD" in
  *'rm -rf /'*) block "dangerous command pattern in terminal tool: rm -rf /" ;;
esac

# Plain words with no git or gh token cannot hold a git or gh call. Quotes, escapes, $, globs
# and operators can spell any word, so those always go to the judge (as in hooks/pre-tool-use.sh).
case "$CMD" in
  *[!A-Za-z0-9\ _./:=,@%+-]*|*[Gg][Ii][Tt]*|*[Gg][Hh]*) ;;
  *) exit 0 ;;
esac

command -v node >/dev/null 2>&1 \
  || block "the bigpowers git guard needs node to judge this command. Install node."
JUDGE="$(find_judge || true)"
[[ -n "$JUDGE" ]] \
  || block "the bigpowers git guard cannot find scripts/lib/git-argv.js. Set BIGPOWERS_ROOT to your bigpowers checkout, or install bigpowers (npm install -g bigpowers)."

[[ -n "$CWD" && -d "$CWD" ]] || CWD="$PWD"
BRANCH="$(git -C "$CWD" rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
VERDICT="$(printf '%s' "$CMD" | GIT_GUARD_BRANCH="$BRANCH" GIT_GUARD_CWD="$CWD" node "$JUDGE" --stdin 2>/dev/null || true)"
case "$VERDICT" in
  allow) exit 0 ;;
  block:*) block "${VERDICT#block: }" ;;
  *) block "the bigpowers git guard helper gave no verdict" ;;
esac
