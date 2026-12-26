#!/usr/bin/env bash
# story: BUG-2026-07-26-story-verify-never-executed
# story: e83s04 BUG-2026-12-22-guard-normalize-probe-serial
# Execute story-level verify: commands declared in specs/epics/*/epic.yaml.
# Tier 2 of the verify arc (GH #106). Tier 1 is run-skill-verify.sh.
#
# Only stories marked `status: done` are gated: a done story asserts its own
# acceptance criteria hold. Backlog/in-progress stories are reported as SKIP.
#
# Usage:
#   bash scripts/run-story-verify.sh              # gate all done stories
#   bash scripts/run-story-verify.sh e80s05       # one story
#   bash scripts/run-story-verify.sh --self-test  # prove the gate can fail

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

# shellcheck source=lib/fail-open-detect.sh
source "$REPO_ROOT/scripts/lib/fail-open-detect.sh"
# shellcheck source=lib/story-verify-memo.sh
source "$REPO_ROOT/scripts/lib/story-verify-memo.sh"

# Stops a verify that hangs. The longest one, the guard fixture table, takes up to 2 minutes on a busy Mac.
VERIFY_TIMEOUT_SECONDS=300

# Portable timeout: macOS lacks GNU timeout; use perl alarm as fallback.
# stdin is closed for every verify command: gate_all reads its record list on
# fd 0, and a child that reads stdin (any test-*.sh sourcing a read loop) would
# otherwise swallow the remaining records and silently shrink the gate.
if command -v timeout >/dev/null 2>&1; then
  run_with_timeout() { timeout "$VERIFY_TIMEOUT_SECONDS" bash -c "$1" </dev/null 2>&1; }
elif command -v perl >/dev/null 2>&1; then
  run_with_timeout() { perl -e "alarm $VERIFY_TIMEOUT_SECONDS; exec @ARGV" bash -c "$1" </dev/null 2>&1; }
else
  run_with_timeout() { bash -c "$1" </dev/null 2>&1; }
fi

# Set for every child: a verify that re-enters this gate (even via a wrapper) is refused.
if [ -n "${BP_STORY_VERIFY_ACTIVE:-}" ]; then
  echo "FAIL: run-story-verify.sh re-entered from inside a story verify (recursion refused)" >&2
  exit 1
fi
export BP_STORY_VERIFY_ACTIVE=1
GATED_STATUS="done"
PASS=0; FAIL=0; SKIP=0
TARGET="${1:-}"

extract_records() {
  node "$REPO_ROOT/scripts/lib/extract-story-verify.js" "${EXTRACT_ROOT:-$REPO_ROOT}"
}

# Report a story whose directive can never fail. Kept separate from execution so
# a fail-open directive is a FAIL even when the command happens to exit 0.
reject_fail_open() {
  local sid="$1" src="$2" cmd="$3"
  echo "FAIL: $sid [$src] — fail-open directive (cannot exit non-zero): $cmd"
  FAIL=$((FAIL + 1))
}

reject_non_executable() {
  local sid="$1" src="$2" cmd="$3"
  echo "FAIL: $sid [$src] — verify is prose, not a runnable command: $cmd"
  FAIL=$((FAIL + 1))
}

run_story_verify() {
  local sid="$1" src="$2" cmd="$3"

  if [[ "$cmd" =~ (bash|sh|source|\.)[[:space:]]+[^[:space:]]*run-story-verify\.sh ]]; then
    echo "FAIL: $sid [$src] — self-referential verify (would recurse): $cmd"
    FAIL=$((FAIL + 1))
    return 1
  fi
  if ! is_executable_verify "$cmd"; then
    reject_non_executable "$sid" "$src" "$cmd"
    return 1
  fi
  if is_fail_open_directive "$cmd"; then
    reject_fail_open "$sid" "$src" "$cmd"
    return 1
  fi

  run_memoized_chain "$cmd"
  local note=""
  [ "$RUN_REUSED" -eq 1 ] && note=" (shared result)"
  if [ "$RUN_RC" -eq 0 ]; then
    echo "PASS: $sid$note"
    PASS=$((PASS + 1))
    return 0
  fi
  echo "FAIL: $sid [$src]$note — $cmd"
  # 124 is what timeout returns; 142 is 128 + SIGALRM, from the perl fallback.
  case "$RUN_RC" in 124|142) echo "      timed out after $VERIFY_TIMEOUT_SECONDS s" ;; esac
  echo "      output: $(echo "$RUN_OUT" | tail -3 | tr '\n' ' ')"
  # Name the failing test. unittest/pytest footers ("FAILED (failures=1)") say a test
  # broke but not which one, so a red gate is undiagnosable from CI logs alone
  # (BUG-2026-11-03-story-verify-output-hides-failing-test).
  local detail
  detail="$(echo "$RUN_OUT" | grep -E '^(FAIL|ERROR): |\.\.\. (FAIL|ERROR)$|^AssertionError|^[A-Za-z]*Error: |^Traceback' \
    | head -3 | tr '\n' ' ')"
  [ -n "$detail" ] && echo "      detail: $detail"
  FAIL=$((FAIL + 1))
  return 1
}

gate_all() {
  local sid src status cmd
  MEMO_DIR=$(mktemp -d)
  while IFS=$'\t' read -r sid src status cmd; do
    [ -z "${sid:-}" ] && continue
    if [ -n "$TARGET" ] && [ "$sid" != "$TARGET" ]; then
      continue
    fi
    if [ -z "$TARGET" ] && [ "$status" != "$GATED_STATUS" ]; then
      echo "SKIP: $sid (status: $status)"
      SKIP=$((SKIP + 1))
      continue
    fi
    run_story_verify "$sid" "$src" "$cmd" || true
  done < <(extract_records)
  rm -rf "$MEMO_DIR"
  MEMO_DIR=""
}

# Shared-command proof: stories that declare the same verify run it once, yet
# each story still gets its own verdict — a failing shared command fails every
# story that declares it, never just the first.
self_test_shared_commands() {
  local root="$1/shared" out runs
  mkdir -p "$root/specs/epics/e98-shared"
  cat > "$root/specs/epics/e98-shared/epic.yaml" <<YAML
id: e98
title: shared-command capsule
stories:
  - id: e98s01
    status: done
    verify: printf x >> $root/ok-runs && test -d $root/specs
  - id: e98s02
    status: done
    verify: printf x >> $root/ok-runs && test -d $root/specs
  - id: e98s03
    status: done
    verify: printf x >> $root/bad-runs && test -f $root/missing
  - id: e98s04
    status: done
    verify: printf x >> $root/bad-runs && test -f $root/missing
  - id: e98s05
    status: done
    verify: printf x >> $root/seg-runs && test -d $root/specs
  - id: e98s06
    status: done
    verify: printf x >> $root/seg-runs && test -d $root/specs/epics
  - id: e98s07
    status: done
    verify: printf x >> $root/seg-runs && test -f $root/missing
YAML
  out=$(EXTRACT_ROOT="$root" TARGET="" PASS=0 FAIL=0 SKIP=0 gate_all)
  local problems=0
  runs=$(wc -c < "$root/ok-runs" | tr -d ' ')
  [ "$runs" = "1" ] || { echo "FAIL: self-test — shared passing command ran $runs times, want 1"; problems=$((problems + 1)); }
  runs=$(wc -c < "$root/bad-runs" | tr -d ' ')
  [ "$runs" = "1" ] || { echo "FAIL: self-test — shared failing command ran $runs times, want 1"; problems=$((problems + 1)); }
  runs=$(wc -c < "$root/seg-runs" | tr -d ' ')
  [ "$runs" = "1" ] || { echo "FAIL: self-test — shared && segment ran $runs times, want 1"; problems=$((problems + 1)); }
  local sid
  for sid in e98s01 e98s02 e98s05 e98s06; do
    echo "$out" | grep -q "^PASS: $sid" || { echo "FAIL: self-test — $sid not reported PASS"; problems=$((problems + 1)); }
  done
  for sid in e98s03 e98s04 e98s07; do
    echo "$out" | grep -q "^FAIL: $sid" || { echo "FAIL: self-test — $sid not reported FAIL"; problems=$((problems + 1)); }
  done
  [ "$problems" -eq 0 ]
}

# A verify that runs past the limit must fail and say so: a killed command leaves no error text, and the
# cause was invisible (BUG-2026-12-22-guard-normalize-probe-serial).
self_test_timeout() {
  command -v timeout >/dev/null 2>&1 || command -v perl >/dev/null 2>&1 || return 0
  local out
  out=$(VERIFY_TIMEOUT_SECONDS=1 MEMO_DIR="" run_story_verify e97s01 self-test "sleep 5")
  if ! echo "$out" | grep -q "^FAIL: e97s01" || ! echo "$out" | grep -q "timed out after 1 s"; then
    echo "FAIL: self-test — a verify past the limit is not reported as timed out: $out"
    return 1
  fi
}

# Anti-vacuity proof: seed a capsule whose done story must fail, and one that
# must pass, then require the runner to agree. A gate that cannot fail is the
# defect this script exists to close (#96/#106) — so it must prove otherwise.
run_self_test() {
  echo "=== run-story-verify self-test ==="
  local tmp_root
  tmp_root=$(mktemp -d)
  trap 'rm -rf "$tmp_root"' EXIT

  mkdir -p "$tmp_root/specs/epics/e99-selftest"
  cat > "$tmp_root/specs/epics/e99-selftest/epic.yaml" <<'YAML'
id: e99
title: self-test capsule
stories:
  - id: e99s01
    title: passing story
    status: done
    verify: test -d specs
  - id: e99s02
    title: failing story
    status: done
    verify: test -f /nonexistent/path/for/story-verify-self-test
  - id: e99s03
    title: fail-open story
    status: done
    verify: test -f /nonexistent || true
  - id: e99s04
    title: prose story
    status: done
    verify: node bin/bigpowers.js setup (interactive in TTY)
  - id: e99s05
    title: backlog story is not gated
    status: backlog
    verify: test -f /nonexistent/should/not/run
YAML

  local records
  records=$(node "$REPO_ROOT/scripts/lib/extract-story-verify.js" "$tmp_root")

  local checked=0 problems=0
  local sid src status cmd
  while IFS=$'\t' read -r sid src status cmd; do
    [ -z "${sid:-}" ] && continue
    checked=$((checked + 1))
    case "$sid" in
      e99s01)
        if is_fail_open_directive "$cmd" || ! is_executable_verify "$cmd"; then
          echo "FAIL: self-test — genuine assertion rejected: $cmd"; problems=$((problems + 1))
        elif ! run_with_timeout "$cmd" >/dev/null; then
          echo "FAIL: self-test — passing fixture did not pass"; problems=$((problems + 1))
        fi
        ;;
      e99s02)
        if run_with_timeout "$cmd" >/dev/null; then
          echo "FAIL: self-test — failing fixture exited 0 (gate cannot fail)"; problems=$((problems + 1))
        fi
        ;;
      e99s03)
        if ! is_fail_open_directive "$cmd"; then
          echo "FAIL: self-test — fail-open directive not detected: $cmd"; problems=$((problems + 1))
        fi
        ;;
      e99s04)
        if is_executable_verify "$cmd"; then
          echo "FAIL: self-test — prose accepted as a command: $cmd"; problems=$((problems + 1))
        fi
        ;;
      e99s05)
        if [ "$status" = "$GATED_STATUS" ]; then
          echo "FAIL: self-test — backlog story reported as done"; problems=$((problems + 1))
        fi
        ;;
    esac
  done <<EOF
$records
EOF

  rm -rf "$tmp_root"
  trap - EXIT

  self_test_shared_commands "$tmp_root" || problems=$((problems + 1))
  self_test_timeout || problems=$((problems + 1))

  if [ "$checked" -lt 5 ]; then
    echo "FAIL: self-test — extractor found $checked/5 fixture stories"
    return 1
  fi
  if [ "$problems" -gt 0 ]; then
    echo "FAIL: self-test — $problems assertion(s) failed"
    return 1
  fi
  echo "PASS: self-test — gate fails on broken stories, passes on sound ones"
  return 0
}

if [ "$TARGET" = "--self-test" ]; then
  run_self_test
  exit $?
fi

gate_all

echo ""
echo "Results: $PASS PASS, $FAIL FAIL, $SKIP SKIP"

if [ -n "$TARGET" ] && [ "$((PASS + FAIL))" -eq 0 ]; then
  echo "ERROR: no story matching '$TARGET' declares a verify: command" >&2
  exit 2
fi

[ "$FAIL" -eq 0 ]
