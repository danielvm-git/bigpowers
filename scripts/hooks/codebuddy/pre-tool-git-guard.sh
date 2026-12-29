#!/usr/bin/env bash
# story: e72s01 e95s01
# scenario: SC-e72s01-P2-02
# codebuddy hook template — same verdict as the Claude guard (also blocks rm -rf /).
set -euo pipefail

block() {
  printf '{"decision":"block","reason":"%s","hookVersion":"1.0.0"}\n' "$1"
  exit 0
}

# The judge is scripts/hooks/host-judge.js of the bigpowers package. A copy of this file finds it in
# $BIGPOWERS_HOME, above this file, above the working directory (also node_modules/bigpowers), beside
# the `bigpowers` command, or in the global npm folder of `node`. When it cannot, it blocks.
find_judge() {
  local self bin d c
  self="$(node -e 'process.stdout.write(require("fs").realpathSync(process.argv[1]))' "${BASH_SOURCE[0]}")"
  bin="$(command -v bigpowers || true)"
  [ -z "$bin" ] || bin="$(node -e 'process.stdout.write(require("fs").realpathSync(process.argv[1]))' "$bin")"
  for d in "${BIGPOWERS_HOME:-}" "${self%/*}" "$PWD" "${bin%/*}" "$(command -v node | sed 's|/[^/]*$||')/../lib/node_modules/bigpowers"; do
    while [ -n "$d" ]; do
      for c in "$d" "$d/node_modules/bigpowers"; do
        if [ -f "$c/scripts/hooks/host-judge.js" ]; then printf '%s' "$c/scripts/hooks/host-judge.js"; return 0; fi
      done
      case "$d" in */*) d="${d%/*}" ;; *) d="" ;; esac
    done
  done
  return 1
}

command -v node >/dev/null 2>&1 || block "BLOCKED: the bigpowers guard needs node to read this command. Install Node.js."
JUDGE="$(find_judge)" || block "BLOCKED: the bigpowers guard cannot find the bigpowers package. Run npm install -g bigpowers or set BIGPOWERS_HOME."
node "$JUDGE" --format hook --rm-root || { rc=$?; [ "$rc" = 2 ] && exit 2; block "BLOCKED: the bigpowers guard failed to read this command."; }
