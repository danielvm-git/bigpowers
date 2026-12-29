#!/usr/bin/env bash
# story: e95s01
# test-host-guard-parity.sh — every host git guard gives the verdict of hooks/pre-tool-use.sh.
#
# BUG-2026-12-28-host-git-guards-miss-commands: the guards shipped for other hosts matched raw
# text, so "git reset  --hard" and "git push origin main --force" passed while
# echo "never run git reset --hard" was blocked. The Claude guard judges the parsed command.
#
# The oracle is the real Claude hook, run on each fixture. Each host guard is run on the same
# fixture in its own payload shape and block format. Then the copy-outside-the-repo and
# judge-unreachable cases (a guard that cannot judge must block and say why) are checked.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ORACLE="$REPO_ROOT/hooks/pre-tool-use.sh"
HOOKS="$REPO_ROOT/scripts/hooks"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

command -v jq >/dev/null || { echo "skip: jq not installed"; exit 0; }
command -v node >/dev/null || { echo "skip: node not installed"; exit 0; }

# A scratch repo on a feature branch, so protected-branch rules do not decide the fixtures.
PROJ="$WORK/proj"; mkdir -p "$PROJ"
git -C "$PROJ" init -q -b feature/parity
git -C "$PROJ" -c user.email=t@t -c user.name=t commit -q --allow-empty -m "chore: init"

# One shared fixture list. Verdicts come from the oracle, not from this file.
FIXTURES=(
  'git reset --hard'
  'git reset  --hard'
  'git -C . reset --hard'
  'git push origin main --force'
  'git push --force origin feature/parity'
  'git push -f origin feature/parity'
  'git push origin feature/parity'
  'git clean -fd'
  'git branch -D old'
  'git checkout .'
  'git status'
  'git log --oneline -3'
  'git diff HEAD'
  'echo "never run git reset --hard"'
  'grep -r "push --force" docs'
  'ls -la'
)

oracle_blocks() { # <command> -> 0 if the Claude guard blocks it
  local rc=0
  jq -nc --arg c "$1" --arg d "$PROJ" '{command:$c, cwd:$d}' \
    | (cd "$PROJ" && bash "$ORACLE") >/dev/null 2>&1 || rc=$?
  [[ $rc -eq 2 ]]
}

# Guard runners print "block" or "allow". Each speaks its host's payload and block format.
run_shell_guard() { # <guard> <command> [extra env assignments via env]
  local out
  out=$(jq -nc --arg c "$2" --arg d "$PROJ" '{tool_input:{command:$c}, cwd:$d}' | (cd "$PROJ" && bash "$1") 2>/dev/null || true)
  if grep -q '"decision":"block"' <<<"$out"; then echo block; else echo allow; fi
}
run_hermes_shell() {
  local out
  out=$(jq -nc --arg c "$2" --arg d "$PROJ" '{tool_name:"terminal", tool_input:{command:$c}, cwd:$d}' | (cd "$PROJ" && bash "$1") 2>/dev/null || true)
  if grep -q '"decision":"block"' <<<"$out"; then echo block; else echo allow; fi
}
run_ts_plugin() { # <plugin.ts> <command>
  (cd "$PROJ" && node --no-warnings --experimental-strip-types -e '
    import(process.argv[1]).then(async (m) => {
      const hooks = [];
      m.register({ registerHook: (e, fn) => { if (e === "tool.execute.before") hooks.push(fn); } });
      const r = await hooks[0]({ command: process.argv[2] });
      console.log(r && r.decision === "block" ? "block" : "allow");
    }).catch((e) => { console.log("error: " + e.message); });
  ' "$1" "$2" 2>/dev/null) | tail -1
}

pass=0; fail=0
ok()  { pass=$((pass + 1)); }
bad() { printf 'DISAGREE %s\n' "$1"; fail=$((fail + 1)); }

SHELL_GUARDS=(codex codebuddy qwen trae windsurf)

# Anti-vacuity: the list must hold both kinds of verdict, or parity proves nothing.
n_block=0; n_allow=0
declare -A EXPECT
for c in "${FIXTURES[@]}"; do
  if oracle_blocks "$c"; then EXPECT["$c"]=block; n_block=$((n_block + 1)); else EXPECT["$c"]=allow; n_allow=$((n_allow + 1)); fi
done
[[ $n_block -ge 5 && $n_allow -ge 5 ]] || { echo "FAIL: oracle gave $n_block blocks and $n_allow allows; the fixture list is too one-sided"; exit 1; }
printf 'oracle (hooks/pre-tool-use.sh): %d blocked, %d allowed over %d fixtures\n' "$n_block" "$n_allow" "${#FIXTURES[@]}"

check() { # <label> <runner> <guard path>
  local label="$1" runner="$2" guard="$3" c got
  [[ -f "$guard" ]] || { bad "$label: $guard missing"; return; }
  for c in "${FIXTURES[@]}"; do
    got=$($runner "$guard" "$c")
    if [[ "$got" == "${EXPECT[$c]}" ]]; then ok; else bad "$label: '$c' -> $got, Claude guard -> ${EXPECT[$c]}"; fi
  done
  printf '  %-22s checked\n' "$label"
}

for h in "${SHELL_GUARDS[@]}"; do check "$h" run_shell_guard "$HOOKS/$h/pre-tool-git-guard.sh"; done
check "hermes shell" run_hermes_shell "$HOOKS/hermes/shell/block-dangerous-terminal.sh"
check "cline plugin" run_ts_plugin "$HOOKS/cline/plugin/guard-git-plugin.ts"
check "kilocode plugin" run_ts_plugin "$HOOKS/kilocode/plugin/guard-git-plugin.ts"

# A template copied into a user project has no scripts/lib next to it. It must find the judge
# through BIGPOWERS_ROOT, or through the `bigpowers` command on PATH, and give the same verdict.
OUT="$WORK/userproject"; mkdir -p "$OUT/.hooks" "$WORK/bin"
ln -s "$REPO_ROOT/bin/bigpowers.js" "$WORK/bin/bigpowers"
for h in "${SHELL_GUARDS[@]}"; do cp "$HOOKS/$h/pre-tool-git-guard.sh" "$OUT/.hooks/$h.sh"; done
cp "$HOOKS/hermes/shell/block-dangerous-terminal.sh" "$OUT/.hooks/hermes.sh"
cp "$HOOKS/cline/plugin/guard-git-plugin.ts" "$OUT/.hooks/cline.ts"
cp "$HOOKS/kilocode/plugin/guard-git-plugin.ts" "$OUT/.hooks/kilocode.ts"
COPY_RESET='git reset  --hard'; COPY_OK='git status'

copied_verdicts() { # prints "<name> <reset-verdict> <status-verdict>" per copied guard, under the current env
  local f
  for h in "${SHELL_GUARDS[@]}"; do f="$OUT/.hooks/$h.sh"; echo "$h $(run_shell_guard "$f" "$COPY_RESET") $(run_shell_guard "$f" "$COPY_OK")"; done
  echo "hermes $(run_hermes_shell "$OUT/.hooks/hermes.sh" "$COPY_RESET") $(run_hermes_shell "$OUT/.hooks/hermes.sh" "$COPY_OK")"
  echo "cline $(run_ts_plugin "$OUT/.hooks/cline.ts" "$COPY_RESET") $(run_ts_plugin "$OUT/.hooks/cline.ts" "$COPY_OK")"
  echo "kilocode $(run_ts_plugin "$OUT/.hooks/kilocode.ts" "$COPY_RESET") $(run_ts_plugin "$OUT/.hooks/kilocode.ts" "$COPY_OK")"
}
expect_copied() { # <label> <want-reset> <want-status>
  local line name r s
  while read -r name r s; do
    if [[ "$r" == "$2" && "$s" == "$3" ]]; then ok; else bad "copied $name ($1): reset='$r' (want $2) status='$s' (want $3)"; fi
  done < <(copied_verdicts)
  printf '  copied templates (%s) checked\n' "$1"
}

BIGPOWERS_ROOT="$REPO_ROOT" expect_copied "BIGPOWERS_ROOT" block allow
PATH="$WORK/bin:$PATH" expect_copied "bigpowers on PATH" block allow
# With no way to find the judge, every guard blocks, and says why.
unreachable() { env -u BIGPOWERS_ROOT -u BIGPOWERS_GIT_ARGV "$@"; }
export -f unreachable 2>/dev/null || true
while read -r name r s; do
  if [[ "$r" == "block" && "$s" == "block" ]]; then ok; else bad "copied $name with no judge: reset='$r' status='$s' (want block block)"; fi
done < <(env -u BIGPOWERS_ROOT -u BIGPOWERS_GIT_ARGV bash -c "$(declare -f run_shell_guard run_hermes_shell run_ts_plugin copied_verdicts); PROJ='$PROJ'; OUT='$OUT'; COPY_RESET='$COPY_RESET'; COPY_OK='$COPY_OK'; SHELL_GUARDS=(${SHELL_GUARDS[*]}); copied_verdicts")
printf '  copied templates (judge unreachable) checked\n'

# The reason must be said out loud, and the shell guards must also block when node is missing.
NONODE="$WORK/nonode"; mkdir -p "$NONODE"
for t in bash jq cat dirname readlink realpath git env sed grep head tr; do p=$(command -v "$t" 2>/dev/null || true); [[ -n "$p" ]] && ln -sf "$p" "$NONODE/$t"; done
for h in "${SHELL_GUARDS[@]}"; do
  out=$(jq -nc --arg c "$COPY_OK" '{tool_input:{command:$c}}' | (cd "$PROJ" && env -i PATH="$NONODE" HOME="$HOME" BIGPOWERS_ROOT="$REPO_ROOT" "$NONODE/bash" "$HOOKS/$h/pre-tool-git-guard.sh") 2>/dev/null || true)
  if grep -q '"decision":"block"' <<<"$out" && grep -qi 'node' <<<"$out"; then ok; else bad "$h without node: want a block that names node, got: ${out:-<nothing>}"; fi
done
printf '  node-missing case checked\n'

# Existing protection that is not a git rule stays.
for h in "${SHELL_GUARDS[@]}"; do
  [[ "$(run_shell_guard "$HOOKS/$h/pre-tool-git-guard.sh" 'rm -rf /')" == block ]] && ok || bad "$h no longer blocks 'rm -rf /'"
done

echo
if [[ $fail -eq 0 ]]; then echo "PASS: $pass checks, no disagreement"; else echo "FAIL: $fail disagreement(s) in $((pass + fail)) checks"; exit 1; fi
