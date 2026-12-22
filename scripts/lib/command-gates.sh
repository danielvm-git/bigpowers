#!/usr/bin/env bash
# story: e86s03 e86s04
# The gates that follow the git guard in hooks/pre-tool-use.sh and hooks/pre/bash.sh. Sourced, not run.
# The verdicts come from scripts/lib/secret-scan.js and scripts/lib/deploy-gate.js; this file only decides whether node must start.
GATES_LIB="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
# Literal spellings, used only when node is missing.
COMMIT_LITERAL='git([[:space:]]+-[^;&|]*)?[[:space:]]+commit([[:space:]]|$)'
DEPLOY_LITERAL='--prod([[:space:]]|$)|(fly|flyctl|wrangler|firebase|eb|sam|cdk|kamal)[[:space:]]+deploy|(npm run|yarn|make)[[:space:]]+deploy([[:space:]]|$)'

# gate_mentions <command> <case-pattern-list>: true when the command, without its quotes and
# backslashes, holds one of the words (any case). Every hook call pays for this, so no process starts.
gate_mentions() {
  local text="$1" word quotes="[\"'\\\\]"
  # Removing quotes from a very large text is slow in bash: let the helper read it.
  [ "${#text}" -le 65536 ] || return 0
  text="${text//$quotes/}"; text="${text//$'\n'/ }"
  shopt -s nocasematch
  for word in $2; do
    case "$text" in *"$word"*) shopt -u nocasematch; return 0 ;; esac
  done
  shopt -u nocasematch
  return 1
}

# gate_secret <command> <session-dir>: echoes the reason to block a commit, or nothing. A scan that
# cannot run is a reason: the commit must not pass unread.
gate_secret() {
  local out cause=""
  gate_mentions "$1" "commit" || return 0
  if ! command -v node >/dev/null 2>&1; then
    [[ ! "$1" =~ $COMMIT_LITERAL ]] || cause="node is not on the agent's PATH"
  else
    out="$(printf '%s' "$1" | HOOK_CWD="$2" node "$GATES_LIB/secret-scan.js" 2>/dev/null || true)"
    case "$out" in
      allow) ;;
      block:*) printf '%s' "${out#block: }" ;;
      *) cause="it gave no verdict" ;;
    esac
  fi
  [ -z "$cause" ] || printf '%s' "BLOCKED: the secret scan could not run on this commit: $cause. Fix the cause, or ask the user to commit from their own terminal."
}

# gate_deploy <command> <decision: ask|deny> <harness>: echoes what is deployed to production, or nothing.
gate_deploy() {
  local out
  gate_mentions "$1" "deploy prod prd vercel railway heroku dokku kamal update-service update-function-code" || return 0
  if ! command -v node >/dev/null 2>&1; then
    if [ "${BIGPOWERS_DEPLOY_APPROVED:-}" != 1 ] && [[ "$1" =~ $DEPLOY_LITERAL ]]; then echo "literal match, node is missing"; fi
    return 0
  fi
  out="$(printf '%s' "$1" | DEPLOY_GATE_DECISION="$2" DEPLOY_GATE_HARNESS="$3" node "$GATES_LIB/deploy-gate.js" 2>/dev/null || true)"
  case "$out" in
    allow|approved) ;;
    deploy:*) printf '%s' "${out#deploy: }" ;;
    *) printf '%s' "the deploy gate gave no verdict" ;;
  esac
}

# gate_deploy_deny_reason <what>: the text of a denied deploy, with the approval route.
gate_deploy_deny_reason() {
  printf '%s' "BLOCKED: production deploy ($1) needs the user's approval. To approve it, the user runs the command in their own terminal, or starts this agent with BIGPOWERS_DEPLOY_APPROVED=1 in its environment. Do not work around this: ask the user."
}
