#!/usr/bin/env bash
# story: e94s04 e86s03 e86s04
# bigpowers — pre-tool-use.sh
# Harness-agnostic Git Safety Hook for Claude Code, Cursor, and Gemini CLI.
# Enforces:
# 1. Block dangerous commands (force push, reset --hard, etc.)
# 2. Enforce Conventional Commits for 'git commit'
# 3. Block direct commits/pushes to protected branches (main, master)
#    unless GIT_BIGPOWERS_LAND=1 (scripts/land-branch.sh only)
# 4. Block a commit that adds a secret (e86s03)
# 5. Ask before a production deploy (deny where the harness has no reliable ask)

set -euo pipefail

# Configuration
PROTECTED_BRANCHES=("main" "master")
# Last-resort literals, used only when the normalizer is unreachable.
LEGACY_DANGEROUS=(
  "git reset --hard"
  "git clean -f"
  "git branch -D"
  "push --force"
  "push -f"
  "gh pr merge"
)
CONVENTIONAL_COMMITS_REGEX='^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\(.+\))?!?:[[:space:]].+'
LAND_MODE="${GIT_BIGPOWERS_LAND:-}"

# Detect mode from environment (for Gemini/Claude/Cursor parity)
# GIT_GUARDRAILS_MODE: claude (default) | cursor | gemini
MODE="${GIT_GUARDRAILS_MODE:-claude}"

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
GUARD_ROOT="$(cd "$(dirname "$SELF_PATH")/.." 2>/dev/null && pwd -P || true)"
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

deny() {
  local reason="$1"
  if [ "$MODE" = "gemini" ]; then
    jq -nc --arg reason "$reason" '{decision: "deny", reason: $reason}'
    # Gemini reads one JSON verdict: stop here, or the trailing "allow" follows.
    exit 0
  else
    echo "$reason" >&2
    exit 2
  fi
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

# Trees written by sync-skills.sh or the website prebuild, relative to the repo root.
GENERATED_PATHS_REGEX='^(\.cursor/rules|\.gemini/extensions|\.windsurf|\.pi/(prompts|skills)|website/src/content/docs)/'

# path_in_bigpowers_checkout <path> <base-dir>: echoes the path below the nearest
# checkout that holds the generator, or nothing. Claude Code sends absolute paths
# and other harnesses relative ones, so matching the raw string misses one of them
# (BUG-2026-12-20-generated-path-guard-absolute). Other projects have no generator:
# their .cursor/rules/ is hand-written and must stay editable.
path_in_bigpowers_checkout() {
  local path="$1" dir root
  [[ "$path" = /* ]] || path="$2/$path"
  dir="$(dirname "$path")"
  # A Write may target a folder that does not exist yet.
  while [ ! -d "$dir" ]; do dir="$(dirname "$dir")"; done
  path="$(cd "$dir" && pwd -P)/${path#"$dir"/}"
  root="$(dirname "$path")"
  while [ ! -f "$root/scripts/sync-skills.sh" ]; do
    [ "$root" != / ] || return 0
    root="$(dirname "$root")"
  done
  printf '%s' "${path#"$root"/}"
}

# Read input from stdin
INPUT=$(cat)

# Without jq the payload cannot be read. A shell command is then blocked, not allowed unread.
if ! command -v jq >/dev/null 2>&1; then
  case "$INPUT" in
    *'"command"'*)
      NO_JQ="BLOCKED: the bigpowers guard needs jq to read this command. Install jq."
      if [ "$MODE" = "gemini" ]; then printf '{"decision":"deny","reason":"%s"}\n' "$NO_JQ"; exit 0; fi
      echo "$NO_JQ" >&2
      exit 2 ;;
  esac
  exit 0
fi

# Extract command and file path using jq (standard in bigpowers)
COMMAND=$(echo "$INPUT" | jq -r '.command // .tool_input.command // empty')
FILE_PATH=$(echo "$INPUT" | jq -r '.file_path // .tool_input.file_path // .path // .tool_input.path // .target_file // .tool_input.target_file // empty')
TOOL_NAME=$(echo "$INPUT" | jq -r '.tool // .name // .tool_name // empty')
# Session working directory from the hook payload. The hook process can start in a
# different checkout than the session (a git worktree session runs from its own
# folder while the harness runs the hook elsewhere), so the branch check below must
# read the session's repo, not the hook's own cwd.
HOOK_CWD=$(echo "$INPUT" | jq -r '.cwd // .tool_input.cwd // empty')

# 0. Check file editing rules
if [ -n "$FILE_PATH" ]; then
  # e86s01: Generated paths are blocked at edit time
  GENERATED_REL="$(path_in_bigpowers_checkout "$FILE_PATH" "${HOOK_CWD:-$PWD}")"
  if [[ "$GENERATED_REL" =~ $GENERATED_PATHS_REGEX ]]; then
    deny "BLOCKED: Generated file '$FILE_PATH' cannot be edited directly. Edit its source instead (skills/*/SKILL.md, or the docs source for website/) and run bash scripts/sync-skills.sh."
  fi

  # e86s02: Tests are locked during fix_bug flow after RED commit
  if [[ "$FILE_PATH" =~ (^|/)test/ ]] || [[ "$FILE_PATH" =~ (^|/)tests/ ]] || [[ "$FILE_PATH" =~ \.test\.[^/]+$ ]] || [[ "$FILE_PATH" =~ _test\.[^/]+$ ]] || [[ "$FILE_PATH" =~ (^|/)test_[^/]+$ ]]; then
    if [ -f specs/state.yaml ] && grep -qE "active_flow:[[:space:]]*fix_bug" specs/state.yaml 2>/dev/null; then
      if git rev-parse --git-dir >/dev/null 2>&1; then
        recent_log=$(git log -n 5 --format=%s 2>/dev/null || true)
        if echo "$recent_log" | grep -qE '^test(\(.+\))?:'; then
          deny "BLOCKED: Test files ($FILE_PATH) are locked during fix_bug after the RED commit. Write the fix in production code (src/), not in tests."
        fi
      fi
    fi
  fi
fi

if [ -z "$COMMAND" ]; then
  [ "$MODE" = "gemini" ] && echo '{"decision":"allow"}'
  exit 0
fi

# 1. Normalized git argv (git push is NOT blanket-blocked). The helper also judges pushes to and
# commits on protected branches from the argv of every git command; ENGINE_OK records that it ran.
ENGINE_OK=false
if GIT_VERDICT="$(classify_git_argv "$COMMAND")"; then
  ENGINE_OK=true
  if [ -n "$GIT_VERDICT" ]; then
    deny "BLOCKED: ${GIT_VERDICT#block: }. Use a safer approach or ask the user."
  fi
else
  for p in "${LEGACY_DANGEROUS[@]}"; do
    if echo "$COMMAND" | grep -qE "$p"; then
      deny "BLOCKED: '$COMMAND' matches dangerous pattern '$p'. Use a safer approach or ask the user."
    fi
  done
fi

# 2. Check for git commit / git push
if [[ "$COMMAND" =~ git[[:space:]]+commit ]] || [[ "$COMMAND" =~ git[[:space:]]+push ]]; then
  if [ -n "$HOOK_CWD" ] && [ -d "$HOOK_CWD" ]; then
    CURRENT_BRANCH=$(git -C "$HOOK_CWD" rev-parse --abbrev-ref HEAD 2>/dev/null || echo "unknown")
  else
    CURRENT_BRANCH=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "unknown")
  fi

  # Push to protected branches, from the text, only when the helper could not run (it reads the
  # target from the argv instead, so `git log main; git push origin feat` is not a push to main).
  # Judge only the push segment (BUG-2026-11-03-guard-push-target-matches-text).
  if [ "$ENGINE_OK" != true ] && [[ "$COMMAND" =~ git[[:space:]]+push ]]; then
    PUSH_SEG="${COMMAND%%[;&|]*}"
    PUSH_TARGETS_PROTECTED=false
    for b in "${PROTECTED_BRANCHES[@]}"; do
      if [[ "$PUSH_SEG" =~ [[:space:]]+$b([[:space:]]|$) ]] \
        || [[ "$PUSH_SEG" =~ :$b([[:space:]]|$) ]] \
        || [[ "$PUSH_SEG" =~ refs/heads/$b ]]; then
        PUSH_TARGETS_PROTECTED=true
        break
      fi
    done
    # Bare `git push` / `git push origin` with no ref (uses upstream from protected HEAD)
    if [ "$PUSH_TARGETS_PROTECTED" = false ]; then
      for b in "${PROTECTED_BRANCHES[@]}"; do
        if [[ "$CURRENT_BRANCH" == "$b" ]] && {
          [[ "$COMMAND" =~ ^git[[:space:]]+push$ ]] \
          || [[ "$COMMAND" =~ ^git[[:space:]]+push[[:space:]]+origin$ ]];
        }; then
          PUSH_TARGETS_PROTECTED=true
          break
        fi
      done
    fi
    if [ "$PUSH_TARGETS_PROTECTED" = true ] && [ "$LAND_MODE" != "1" ]; then
      deny "BLOCKED: Direct push to protected branch is forbidden. Use kickoff-branch + release-branch (solo-local: scripts/land-branch.sh) or team-pr via gh."
    fi
  fi

  # Conventional Commits for 'git commit'
  if [[ "$COMMAND" =~ git[[:space:]]+commit ]]; then
    MSG=""
    if [[ "$COMMAND" =~ -m[[:space:]]+\"([^\"]+)\" ]]; then
      MSG="${BASH_REMATCH[1]}"
    elif [[ "$COMMAND" =~ -m[[:space:]]+\'([^\']+)\' ]]; then
      MSG="${BASH_REMATCH[1]}"
    fi

    if [ -n "$MSG" ]; then
      SUBJECT="$(commit_subject "$MSG" "$COMMAND")"
      if [[ ! "$SUBJECT" =~ $CONVENTIONAL_COMMITS_REGEX ]]; then
        deny "BLOCKED: Commit message must follow Conventional Commits: <type>(<scope>): <subject>. Valid types: feat, fix, docs, style, refactor, perf, test, build, ci, chore."
      fi

      if [ ${#SUBJECT} -gt 72 ]; then
        deny "BLOCKED: Commit subject line must be 72 characters or less."
      fi

      # Block AI agent attribution (P1 — NEVER Co-authored-by:). The footer may
      # ride ANY -m paragraph, not only the first; the subject check above only
      # reads the first paragraph, so scan the whole command for the token
      # (BUG-2026-11-03-guard-attribution-second-m).
      if echo "$COMMAND" | grep -qiE 'co[- ]authored[- ]by:[[:space:]]'; then
        deny "BLOCKED: Commit must not include Co-authored-by: footer. All commits must appear as if authored solely by the human user (CONVENTIONS.md § Git Attribution)."
      fi
    fi

    # Block direct commits to main unless land script is active. The helper judges this itself, in
    # the repository a cd or git -C moves to; this text check runs only when the helper could not.
    for b in "${PROTECTED_BRANCHES[@]}"; do
      if [ "$ENGINE_OK" != true ] && [[ "$CURRENT_BRANCH" == "$b" ]]; then
        if [ "$LAND_MODE" != "1" ]; then
          deny "BLOCKED: Direct commits to protected branch '$b' are forbidden. Use kickoff-branch to start a feature branch, or scripts/land-branch.sh to integrate."
        fi
      fi
    done
  fi
fi

# 3. Gates that live in the package, next to the git rules.
if ! . "$GUARD_ROOT/scripts/lib/command-gates.sh" 2>/dev/null; then
  if [[ "$COMMAND" =~ git([[:space:]]+-[^;\&|]*)?[[:space:]]+commit([[:space:]]|$) ]]; then
    deny "BLOCKED: the secret scan could not run on this commit: scripts/lib/command-gates.sh is missing. Install the hook as a link to the bigpowers package, not as a copy."
  fi
  if [[ "$COMMAND" =~ --prod([[:space:]]|$)|[[:space:]:]deploy([[:space:]]|$) ]]; then
    deny "BLOCKED: this may be a production deploy, and the hook cannot check it: scripts/lib/command-gates.sh is missing. Install the hook as a link to the bigpowers package, not as a copy."
  fi
  gate_secret() { :; }
  gate_deploy() { :; }
fi

# e86s03: a commit must not add a secret.
GATE_CWD="${HOOK_CWD:-$PWD}"
[ -d "$GATE_CWD" ] || GATE_CWD="$PWD"
SECRET_REASON="$(gate_secret "$COMMAND" "$GATE_CWD")"
[ -z "$SECRET_REASON" ] || deny "$SECRET_REASON"

# e86s04: a production deploy asks. Only Claude Code enforces "ask", and in bypassPermissions only a
# deny is documented to hold (https://code.claude.com/docs/en/hooks-guide). Cursor ignores a hook's "ask"
# (https://forum.cursor.com/t/155438), so it gets a deny, as Gemini does.
DEPLOY_DECISION=deny
PERMISSION_MODE=$(echo "$INPUT" | jq -r '.permission_mode // empty')
if [ "$MODE" = "claude" ] && [ "$PERMISSION_MODE" != "bypassPermissions" ]; then DEPLOY_DECISION=ask; fi
DEPLOY_WHAT="$(gate_deploy "$COMMAND" "$DEPLOY_DECISION" "$MODE")"
if [ -n "$DEPLOY_WHAT" ]; then
  [ "$DEPLOY_DECISION" = ask ] || deny "$(gate_deploy_deny_reason "$DEPLOY_WHAT")"
  jq -nc --arg reason "bigpowers: this is a production deploy ($DEPLOY_WHAT). Approve it only if the tests passed and you want it live now." \
    '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: $reason}}'
  exit 0
fi

# Allow everything else
if [ "$MODE" = "gemini" ]; then
  echo '{"decision":"allow"}'
fi
exit 0
