#!/usr/bin/env bash
# story: e82s03
# story: e94s04 e86s03 e86s04
# bigpowers — pre-tool-use hook for OMP bash tool
# Shell fallback for runtimes that invoke hooks as processes rather than
# calling the TypeScript extension directly. Blocks dangerous git commands
# and enforces Conventional Commits. Primary implementation lives in
# extensions/omp-hooks.ts (ExtensionAPI tool_call handler).
set -euo pipefail

INPUT=$(cat)
# Without jq the payload cannot be read: a shell command is blocked, not allowed unread.
if ! command -v jq >/dev/null 2>&1; then
  case "$INPUT" in
    *'"command"'*) echo '{"decision":"block","reason":"BLOCKED: the bigpowers guard needs jq to read this command. Install jq."}' ;;
  esac
  exit 0
fi
COMMAND=$(echo "$INPUT" | jq -r '.command // .tool_input.command // empty' 2>/dev/null || true)
[ -z "$COMMAND" ] && exit 0

# Last-resort literals, used only when the normalizer is unreachable.
LEGACY_DANGEROUS=(
  "git reset --hard"
  "git clean -f"
  "git branch -D"
  "push --force"
  "push -f"
  "gh pr merge"
)
PROTECTED_BRANCHES=("main" "master")
COMMIT_MSG_RE='-m[[:space:]]+"([^"]+)"'
CONVENTIONAL_RE='^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([^)]+\))?!?:[[:space:]].+'

# --- Normalized git argv (BUG-2026-11-03-guard-git-flag-normalize, #184) ------
# Literal substring matching cannot see a global flag in front of the subcommand
# or a flag between the subcommand and the destructive option: the destructive
# tokens are all still there, only their position changed. The rules live in
# scripts/lib/git-argv.js and are mirrored in extensions/omp-hooks.ts;
# scripts/test-guard-git-normalize.js fails if the two disagree on any fixture.
SELF_PATH="${BASH_SOURCE[0]}"
# Only pay for realpath when the hook actually is a symlink (installed copies).
# This hook runs on every tool call, so a spawn per invocation is real latency.
if [ -L "$SELF_PATH" ] && command -v node >/dev/null 2>&1; then
  SELF_PATH="$(node -e 'process.stdout.write(require("fs").realpathSync(process.argv[1]))' "$SELF_PATH" 2>/dev/null || echo "$SELF_PATH")"
fi
# This hook lives in hooks/pre/, so the package root is two levels up (it was one, so the
# normalizer was never found and every command fell back to the literal patterns).
GUARD_ROOT="$(cd "$(dirname "$SELF_PATH")/../.." 2>/dev/null && pwd -P || true)"
GIT_ARGV="$GUARD_ROOT/scripts/lib/git-argv.js"

# classify_git_argv <command>: echoes "block: <reason>" or nothing.
# Fast path: a command with no "git" or "gh" token cannot contain a git or gh invocation, so
# the helper (a node start) is skipped. Returns 1 when the helper cannot run
# (node missing, or hook symlinked outside the package): the caller must then
# fall back to the legacy literal patterns instead of allowing everything. When node runs
# but the helper gives no verdict (a crash, a command too large to read), the command is blocked.
classify_git_argv() {
  local cmd="$1" out=""
  # Skip the helper only for plain words with no "git" or "gh" in any case. Quotes, escapes, $, globs,
  # braces, operators and newlines can spell any word (g''h, $'\x67h', g[h], {gh,}), so such a
  # command always goes to the helper.
  case "$cmd" in
    *[!A-Za-z0-9\ _./:=,@%+-]*|*[Gg][Ii][Tt]*|*[Gg][Hh]*) ;;
    *) return 0 ;;
  esac
  command -v node >/dev/null 2>&1 && [ -f "$GIT_ARGV" ] || return 1
  # The protected-branch rules judge the session's branch, or the repository a cd or git -C moves to.
  # The command goes on stdin: an argument has a size limit, and a failed start must not read as allow.
  local branch cwd="${HOOK_CWD:-$PWD}"
  # A payload cwd that does not exist falls back to the hook process cwd, as the text checks do.
  [ -d "$cwd" ] || cwd="$PWD"
  branch="$(git -C "$cwd" rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
  out="$(printf '%s' "$cmd" | GIT_GUARD_BRANCH="$branch" GIT_GUARD_CWD="$cwd" node "$GIT_ARGV" --stdin 2>/dev/null || true)"
  case "$out" in
    block:*) printf '%s' "$out" ;;
    allow) ;;
    *) printf '%s' "block: the git guard helper gave no verdict" ;;
  esac
  return 0
}

# commit_subject <message> <command>: the first line of a commit message. For `-m "$(cat <<'EOF'` the
# message is the heredoc body, and git drops the blank lines before it.
HEREDOC_MSG_RE='^\$\([[:space:]]*cat[[:space:]]+<<'
HEREDOC_BODY_RE='-m[[:space:]]+"\$\([[:space:]]*cat[[:space:]]+<<-?[[:blank:]]*[^[:space:]|;&<>()]+[[:blank:]]*'$'\n''(.*)'
commit_subject() {
  local text="$1"
  if [[ "$text" =~ $HEREDOC_MSG_RE ]] && [[ "$2" =~ $HEREDOC_BODY_RE ]]; then
    text="${BASH_REMATCH[1]}"
    text="${text#"${text%%[![:space:]]*}"}"
  fi
  printf '%s' "${text%%$'\n'*}"
}

ENGINE_OK=false
if GIT_VERDICT="$(classify_git_argv "$COMMAND")"; then
  ENGINE_OK=true
  if [ -n "$GIT_VERDICT" ]; then
    printf '{"decision":"block","reason":"BLOCKED: %s"}\n' "${GIT_VERDICT#block: }"
    exit 0
  fi
else
  for p in "${LEGACY_DANGEROUS[@]}"; do
    if echo "$COMMAND" | grep -qE "$p"; then
      printf '{"decision":"block","reason":"BLOCKED: dangerous pattern %s"}\n' "$p"
      exit 0
    fi
  done
fi

if [[ "$COMMAND" =~ git[[:space:]]+commit ]]; then
  MSG=""
  # Parentheses inside [[ =~ ]] must come from a variable, not the literal
  # pattern: bash parses `([^"]+)` as a syntax error (pre-existing since #118,
  # so this fallback hook never ran; BUG-2026-11-03-guard-git-flag-normalize).
  if [[ "$COMMAND" =~ $COMMIT_MSG_RE ]]; then MSG="${BASH_REMATCH[1]}"; fi
  if [ -n "$MSG" ] && [[ ! "$(commit_subject "$MSG" "$COMMAND")" =~ $CONVENTIONAL_RE ]]; then
    echo '{"decision":"block","reason":"BLOCKED: Conventional Commits required"}'
    exit 0
  fi
  # The helper judges commits on protected branches itself (in the repository a cd or git -C moves
  # to, and allowing land mode); this text check runs only when the helper could not.
  BRANCH=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "unknown")
  for b in "${PROTECTED_BRANCHES[@]}"; do
    if [ "$ENGINE_OK" != true ] && [[ "$BRANCH" == "$b" ]]; then
      printf '{"decision":"block","reason":"BLOCKED: direct commit to %q"}\n' "$b"
      exit 0
    fi
  done
fi

# The gates of hooks/pre-tool-use.sh. This runtime has no "ask", so a deploy is blocked with its approval route.
block() { jq -nc --arg reason "$1" '{decision: "block", reason: $reason}'; exit 0; }
if ! . "$GUARD_ROOT/scripts/lib/command-gates.sh" 2>/dev/null; then
  if [[ "$COMMAND" =~ git([[:space:]]+-[^;\&|]*)?[[:space:]]+commit([[:space:]]|$) ]]; then
    block "BLOCKED: the secret scan could not run on this commit: scripts/lib/command-gates.sh is missing. Install the hook as a link to the bigpowers package, not as a copy."
  fi
  if [[ "$COMMAND" =~ --prod([[:space:]]|$)|[[:space:]:]deploy([[:space:]]|$) ]]; then
    block "BLOCKED: this may be a production deploy, and the hook cannot check it: scripts/lib/command-gates.sh is missing."
  fi
  gate_secret() { :; }
  gate_deploy() { :; }
fi

# e86s03: a commit must not add a secret.
GATE_CWD="$(echo "$INPUT" | jq -r '.cwd // .tool_input.cwd // empty' 2>/dev/null || true)"
[ -d "$GATE_CWD" ] || GATE_CWD="$PWD"
SECRET_REASON="$(gate_secret "$COMMAND" "$GATE_CWD")"
[ -z "$SECRET_REASON" ] || block "$SECRET_REASON"
DEPLOY_WHAT="$(gate_deploy "$COMMAND" deny pi)"
[ -z "$DEPLOY_WHAT" ] || block "$(gate_deploy_deny_reason "$DEPLOY_WHAT")"

exit 0
