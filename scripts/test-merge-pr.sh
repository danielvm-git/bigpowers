#!/usr/bin/env bash
# story: e94s02 e94s03
# story: e95s03
# Tests for scripts/merge-pr.sh: the tier decides who merges, and a merge waits for finished,
# green checks on the exact head commit. A fake `gh` on PATH serves fixtures and records every call.
# Usage: test-merge-pr.sh [--checks-gate | --ci-lock]
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
MERGE="$REPO_ROOT/scripts/merge-pr.sh"
ONLY="${1:-}"
FAST="--timeout 2 --interval 1"

pass_count=0
fail_count=0
OUT=""
CODE=0

ok() { echo "  PASS $1"; pass_count=$((pass_count + 1)); }
FAILED=""
bad() { echo "  FAIL $1 ($2)"; fail_count=$((fail_count + 1)); FAILED="$FAILED"$'\n'"  - $1: $(printf '%s' "$2" | tr '\n' ' ' | cut -c1-240)"; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FX="$TMP/fx"; BIN="$TMP/bin"; GHLOG="$TMP/gh.log"
mkdir -p "$FX" "$BIN"

# A fake gh: answers from fixtures and logs every call. It refuses every `gh pr` call, as a cloud
# session refuses the GraphQL behind it (e95s03), and serves REST only: the files list (so the real
# classifier runs end to end), the PR, its check runs and statuses, the merge and the branch delete.
# The check runs walk a sequence, one entry per poll.
cat > "$BIN/gh" <<'SHIM'
#!/usr/bin/env bash
echo "$*" >> "$GHLOG"
counter() { local f="$FX/$1-$2"; local c; c="$(cat "$f" 2>/dev/null || echo 0)"; echo $((c + 1)) > "$f"; echo "$c"; }
[ "$1" = api ] || { echo "GraphQL: HTTP 403 ($*)" >&2; exit 1; }
shift
method=GET
[ "$1" != -X ] || { method="$2"; shift 2; }
path="${1#repos/\{owner\}/\{repo\}/}"; endpoint="${path%%\?*}"
page="$(printf '%s' "$path" | sed -nE 's/.*[?&]page=([0-9]+).*/\1/p')"
case "$method $endpoint" in
  "GET pulls/"*/files) n="${endpoint#pulls/}"; cat "$FX/files-${n%/files}.jsonl" ;;
  "GET pulls/"*)
    n="${endpoint#pulls/}"; c="$(counter views "$n")"
    f="$FX/view-$n.$c.json"; [ -f "$f" ] || f="$FX/view-$n.json"   # view-N.<call>.json overrides one call
    [ ! -f "$FX/hint-$n" ] || cat "$FX/hint-$n" >&2                  # gh >= 2.105: the agent hint, on stderr
    cat "$f" 2>/dev/null || { echo "no such pull request" >&2; exit 1; } ;;
  "GET commits/"*/check-runs)
    n="$(cat "$FX/current")"
    [ "$page" != 1 ] || counter polls "$n" > "$FX/poll-$n"
    c="$(cat "$FX/poll-$n")"
    f="$FX/checks-$n.$c"; [ -f "$f" ] || f="$FX/checks-$n.last"
    [ "$page" = 1 ] || f="$FX/checks-$n.page$page"
    body="$(cat "$f")" || exit 1
    [ "$body" != ERROR ] || { echo "HTTP 502" >&2; exit 1; }
    printf '%s\n' "$body" ;;
  "GET commits/"*/status)
    n="$(cat "$FX/current")"; body="$(cat "$FX/status-$n" 2>/dev/null || echo '{"total_count":0,"statuses":[]}')"
    [ "$body" != ERROR ] || { echo "HTTP 502" >&2; exit 1; }
    printf '%s\n' "$body" ;;
  "PUT pulls/"*/merge)
    n="${endpoint#pulls/}"; n="${n%/merge}"
    if [ -f "$FX/merge-$n.fail" ]; then echo "Head branch was modified. Review and try the merge again. (HTTP 409)" >&2; exit 1; fi
    echo '{"merged":true}' ;;
  "DELETE git/refs/heads/"*) : ;;
  *) echo "unexpected gh call: $method $path" >&2; exit 99 ;;
esac
SHIM
chmod +x "$BIN/gh"

# A repo whose origin/main holds the real policy, so --policy-ref has something to read.
ORIGIN="$TMP/origin.git"; CLONE="$TMP/clone"
git init -q --bare -b main "$ORIGIN"
git clone -q "$ORIGIN" "$CLONE" 2>/dev/null
(
  cd "$CLONE" && git config user.email t@t && git config user.name t
  mkdir specs && cp "$REPO_ROOT/specs/risk-paths.yaml" specs/
  git add . && git commit -q -m policy && git push -q origin HEAD:main
)

SHA="0123456789abcdef0123456789abcdef01234567"
MOVED="fedcba9876543210fedcba9876543210fedcba98"

# checks_json <spec>: a check-runs page. spec is buckets joined by "+", or "none"
checks_json() {
  local out="" i=0 b
  local IFS='+'
  if [ "$1" != none ]; then
    for b in $1; do
      i=$((i + 1)); [ -z "$out" ] || out="$out,"
      case "$b" in
        pending) out="$out{\"name\":\"c$i\",\"status\":\"in_progress\",\"conclusion\":null}" ;;
        *) case "$b" in pass) b=success ;; fail) b=failure ;; cancel) b=cancelled ;; skipping) b=skipped ;; esac
           out="$out{\"name\":\"c$i\",\"status\":\"completed\",\"conclusion\":\"$b\"}" ;;
      esac
    done
  fi
  echo "{\"total_count\":$i,\"check_runs\":[$out]}"
}

# seq_checks <n> <spec>...: one spec per poll; the last one repeats
seq_checks() {
  local n="$1" i=0 spec; shift
  for spec in "$@"; do checks_json "$spec" > "$FX/checks-$n.$i"; checks_json "$spec" > "$FX/checks-$n.last"; i=$((i + 1)); done
}

# view <n> <sha> <state> <draft>: the REST pull request object
view() {
  printf '{"base":{"ref":"main","repo":{"full_name":"o/r"}},"head":{"ref":"feat/x","sha":"%s","repo":{"full_name":"o/r"}},"state":"%s","draft":%s,"html_url":"https://github.com/o/r/pull/%s"}\n' "$2" "$3" "$4" "$1"
}

# pr <n> <checks-spec> <file>...: fixtures for one open, non-draft PR
pr() {
  local n="$1" spec="$2"; shift 2
  view "$n" "$SHA" open false > "$FX/view-$n.json"
  : > "$FX/files-$n.jsonl"
  local f; for f in "$@"; do printf '{"f":"%s","p":null}\n' "$f" >> "$FX/files-$n.jsonl"; done
  seq_checks "$n" "$spec"
}

# pr_state <n> <state> <draft>: an existing-style PR that is closed or a draft
pr_state() {
  view "$1" "$SHA" "$2" "$3" > "$FX/view-$1.json"
  : > "$FX/files-$1.jsonl"; seq_checks "$1" pass
}

run() {
  : > "$GHLOG"; CODE=0; echo "${1:-}" > "$FX/current"
  OUT="$(cd "$CLONE" && PATH="$BIN:$PATH" FX="$FX" GHLOG="$GHLOG" bash "$MERGE" "$@" 2>&1)" || CODE=$?
}

# run_without_node: the classifier cannot start, so it gives no verdict at all
NONODE="$TMP/nonode"; mkdir -p "$NONODE"
for t in bash env jq git sed cat head dirname grep tr mktemp sleep; do ln -s "$(command -v "$t")" "$NONODE/$t"; done
run_without_node() {
  : > "$GHLOG"; CODE=0; echo "${1:-}" > "$FX/current"
  OUT="$(cd "$CLONE" && PATH="$BIN:$NONODE" FX="$FX" GHLOG="$GHLOG" bash "$MERGE" "$@" 2>&1)" || CODE=$?
}

# A jq that treats an empty input with -e as success, as some versions do (the CI runner's jq did;
# this is the bug "a PR with no checks" hit there: the empty reply was judged as a list of checks).
JQ_REAL="$(command -v jq)"; JQ_LAX="$TMP/jqlax"; mkdir -p "$JQ_LAX"
cat > "$JQ_LAX/jq" <<LAX
#!/usr/bin/env bash
in="\$(cat)"
[ -n "\${in//[[:space:]]/}" ] || exit 0
printf '%s' "\$in" | exec "$JQ_REAL" "\$@"
LAX
chmod +x "$JQ_LAX/jq"
run_lax_jq() {
  : > "$GHLOG"; CODE=0; echo "${1:-}" > "$FX/current"
  OUT="$(cd "$CLONE" && PATH="$JQ_LAX:$BIN:$PATH" FX="$FX" GHLOG="$GHLOG" bash "$MERGE" "$@" 2>&1)" || CODE=$?
}

merged() { grep -q '^api -X PUT .*/merge ' "$GHLOG"; }
merge_calls() { grep -c '^api -X PUT .*/merge ' "$GHLOG" || true; }
polls() { grep -c 'check-runs?per_page=100&page=1$' "$GHLOG" || true; }

expect() {
  local label="$1" want_code="$2" want_merge="$3"
  local did=no; merged && did=yes
  if [ "$CODE" -eq "$want_code" ] && [ "$did" = "$want_merge" ]; then ok "$label"; else bad "$label" "exit $CODE (want $want_code), merged=$did (want $want_merge): $OUT"; fi
}

# expect_attempt <label> <code>: the merge call was made once and refused, so only the exit code is judged
expect_attempt() {
  if [ "$CODE" -eq "$2" ] && [ "$(merge_calls)" -eq 1 ]; then ok "$1"; else bad "$1" "exit $CODE (want $2), merge calls $(merge_calls): $OUT"; fi
}

expect_out() {
  if printf '%s' "$OUT" | grep -q -- "$2"; then ok "$1"; else bad "$1" "no '$2' in: $OUT"; fi
}

checks_gate_tests() {
  echo "-- checks gate"
  pr 20 fail+pass docs/x.md;                run 20 $FAST; expect "a failed check blocks a low PR" 1 no
  expect_out "the block names the failing check" "c1"
  pr 21 pending docs/x.md;                  run 21 $FAST; expect "checks that never finish time out" 2 no
  pr 22 pass+pass website/src/pages/a.astro; run 22 $FAST; expect "a medium PR with green checks merges" 0 yes
}

ci_lock_tests() {
  echo "-- CI lock"
  pr 30 pending docs/x.md; seq_checks 30 pending pending pass
  run 30 --timeout 10 --interval 1;         expect "pending checks are waited for, then the PR merges" 0 yes
  if [ "$(polls)" -ge 3 ]; then ok "it polled until the checks finished"; else bad "it polled until the checks finished" "polls $(polls)"; fi
  pr 31 pending docs/x.md;                  run 31 $FAST; expect "pending at the timeout is exit 2, no merge" 2 no
  expect_out "the timeout never says merged" "pending"
  pr 32 none docs/x.md;                     run 32 $FAST; expect "a PR with no checks is exit 4, no merge" 4 no
  pr 46 none docs/x.md;                     run_lax_jq 46 $FAST; expect "no checks is exit 4 even where jq -e accepts an empty input" 4 no
  if printf '%s' "$OUT" | grep -q "integer expression"; then bad "no shell errors from an empty reply" "$OUT"; else ok "no shell errors from an empty reply"; fi
  pr 33 none docs/x.md; seq_checks 33 none none pass
  run 33 --timeout 10 --interval 1;         expect "checks that appear late are waited for" 0 yes
  pr 34 fail docs/x.md;                     run 34 --timeout 10 --interval 1; expect "a failed check stops at once, exit 1" 1 no
  if [ "$(polls)" -eq 1 ]; then ok "a failure does not keep polling"; else bad "a failure does not keep polling" "polls $(polls)"; fi
  pr 35 cancel docs/x.md;                   run 35 $FAST; expect "a cancelled check blocks" 1 no
  pr 36 pending+fail docs/x.md;             run 36 --timeout 10 --interval 1; expect "a failure wins over a pending check" 1 no
  pr 37 skipping docs/x.md;                 run 37 $FAST; expect "only skipped checks is exit 4, no merge" 4 no
  pr 38 pass+skipping docs/x.md;            run 38 $FAST; expect "pass plus skipped merges" 0 yes
  pr 47 pass docs/x.md
  printf '{"total_count":1,"check_runs":[{"name":"evil\\u001b[31mred","status":"completed","conclusion":"failure"}]}\n' > "$FX/checks-47.0"; cp "$FX/checks-47.0" "$FX/checks-47.last"
  run 47 $FAST; expect "a failed check with a hostile name still blocks" 1 no
  if printf '%s' "$OUT" | grep -q $'\x1b'; then bad "a check name cannot carry control characters to the terminal" "$OUT"; else ok "a check name cannot carry control characters to the terminal"; fi
  pr 39 mystery docs/x.md;                  run 39 $FAST; expect "an unknown check bucket blocks" 1 no
  pr 40 pass docs/x.md
  view 40 "$MOVED" open false > "$FX/view-40.1.json"
  run 40 $FAST;                             expect "a head that moved after the checks is exit 5, no merge" 5 no
  expect_out "the message names the moved head" "moved"
  pr 41 pass docs/x.md; : > "$FX/merge-41.fail"
  view 41 "$MOVED" open false > "$FX/view-41.2.json"
  run 41 $FAST;                             expect_attempt "a merge rejected for a moved head is exit 5, tried once, not retried" 5
  pr 42 pass docs/x.md; : > "$FX/merge-42.fail"
  run 42 $FAST;                             expect_attempt "a merge that fails for another reason is exit 1" 1
  pr 43 pending hooks/pre-tool-use.sh;      run 43 $FAST; expect "a high PR is handed over before any check is polled" 3 no
  if [ "$(polls)" -eq 0 ]; then ok "no checks are polled for a high PR"; else bad "no checks are polled for a high PR" "polls $(polls)"; fi
  pr 44 pending docs/x.md;                  run 44 --dry-run; expect "--dry-run does not wait for pending checks" 0 no
  expect_out "--dry-run says it would wait" "would wait"
  pr 45 pass docs/x.md;                     run 45 --timeout abc; expect "a bad --timeout is a usage error" 64 no
  run 45 --interval 0;                      expect "a zero --interval is a usage error" 64 no
}

section_header() { echo "=== $1 ==="; }
# The failed cases are listed again right before the summary: a CI log that keeps only the last
# lines of this test still names them.
summary() { [ -z "$FAILED" ] || { echo ""; echo "Failed cases:$FAILED"; }; echo ""; echo "=== Summary: $pass_count passed, $fail_count failed ==="; }
finish() { summary; [ "$fail_count" -eq 0 ]; exit $?; }

case "$ONLY" in
  --checks-gate) section_header "merge-pr checks gate (e94s02)"; checks_gate_tests; finish ;;
  --ci-lock) section_header "merge-pr CI lock (e94s03)"; ci_lock_tests; finish ;;
  "") ;;
  *) echo "unknown option: $ONLY" >&2; exit 2 ;;
esac

section_header "merge-pr (e94s02, e94s03)"
echo "-- the tier decides"
pr 7 pass hooks/pre-tool-use.sh;          run 7
expect "a high PR is handed to the human" 3 no
expect_out "the handoff names the rule" "hooks"
expect_out "the handoff gives the human's command" "gh pr merge 7 --squash"
pr 8 pass docs/x.md;                      run 8
expect "a low PR with green checks merges" 0 yes
if grep -qF "api -X PUT repos/{owner}/{repo}/pulls/8/merge -f merge_method=squash -f sha=$SHA" "$GHLOG"; then ok "the merge is a squash pinned to the verified head"; else bad "the merge is a squash pinned to the verified head" "$(cat "$GHLOG")"; fi
pr 9 pass docs/x.md;                      run 9 --dry-run
expect "--dry-run never merges" 0 no
expect_out "--dry-run says what it would do" "would merge"
expect_out "--dry-run shows the tier" "low"
pr 10 pass brand/new/file.txt;            run 10
expect "an unknown path is handed to the human" 3 no

echo "-- the engine that judges is the base's (review round 2, PR 275)"
# A checkout that holds merge-pr.sh and the classifier itself: in the normal flow the agent runs them
# from the PR branch, so a PR that changes them must not be judged by its own copy.
ORIGIN2="$TMP/origin2.git"; SELF="$TMP/self"
git init -q --bare -b main "$ORIGIN2"
git clone -q "$ORIGIN2" "$SELF" 2>/dev/null
(
  cd "$SELF" && git config user.email t@t && git config user.name t
  mkdir -p specs scripts/lib && cp "$REPO_ROOT/specs/risk-paths.yaml" specs/
  cp "$REPO_ROOT/scripts/merge-pr.sh" "$REPO_ROOT/scripts/classify-pr-risk.sh" scripts/
  for l in skill-common.sh classify-pr-risk.js land-risk-engine.sh; do
    [ ! -f "$REPO_ROOT/scripts/lib/$l" ] || cp "$REPO_ROOT/scripts/lib/$l" scripts/lib/
  done
  ln -s "$REPO_ROOT/node_modules" node_modules && echo node_modules > .gitignore
  git add . && git commit -q -m engine && git push -q origin HEAD:main
)
run_self() {
  : > "$GHLOG"; CODE=0; echo "${1:-}" > "$FX/current"
  OUT="$(cd "$SELF" && PATH="$BIN:$PATH" FX="$FX" GHLOG="$GHLOG" bash "$SELF/scripts/merge-pr.sh" "$@" 2>&1)" || CODE=$?
}
pr 60 pass docs/x.md;                     run_self 60 --dry-run
expect "the base's own engine judges a low PR as low" 0 no
echo "// changed" >> "$SELF/scripts/lib/classify-pr-risk.js"
pr 61 pass docs/x.md;                     run_self 61 --dry-run
expect "a changed classifier in the working tree hands the PR to the human" 3 no
expect_out "the handoff says the engine differs from the base" "engine"
( cd "$SELF" && git checkout -q -- scripts/lib/classify-pr-risk.js )

# Every file the merge scripts source must be in the engine list, or a changed copy judges itself.
for f in $(cd "$REPO_ROOT/scripts" && /usr/bin/grep -hoE 'lib/[A-Za-z0-9_.-]+\.sh' merge-pr.sh land-branch.sh lib/land-branch-push.sh | sort -u); do
  if /usr/bin/grep -q "scripts/$f$" "$REPO_ROOT/scripts/lib/land-risk-engine.sh"; then ok "the engine list holds scripts/$f"; else bad "the engine list holds scripts/$f" "missing from RISK_ENGINE_FILES"; fi
done

echo "-- fail closed"
view 11 "$SHA" open false | sed 's/"ref":"main"/"ref":"nobranch"/' > "$FX/view-11.json"
printf '{"f":"docs/x.md","p":null}\n' > "$FX/files-11.jsonl"; seq_checks 11 pass
run 11
expect "a base without a readable policy is handed to the human" 3 no
( cd "$CLONE" && sed -i.bak 's#^  - name: hooks#  - name: hooks-old#; s#^    tier: high#    tier: low#' specs/risk-paths.yaml && rm -f specs/risk-paths.yaml.bak )
pr 12 pass hooks/pre-tool-use.sh;         run 12
expect "a loosened working-tree policy does not lower the tier" 3 no
( cd "$CLONE" && git checkout -q -- specs/risk-paths.yaml )
pr 15 pass docs/x.md;                     run_without_node 15
expect "no verdict from the classifier is handed to the human" 3 no

echo "-- the PR itself"
pr_state 13 closed false;                 run 13; expect "a closed PR is not merged" 1 no
pr_state 14 open true;                    run 14; expect "a draft PR is not merged" 1 no
run 99;                                   expect "an unreadable PR is not merged" 1 no

echo "-- usage"
run abc;                                  expect "a non-numeric PR is a usage error" 64 no
run;                                      expect "no PR is a usage error" 64 no
run 8 --nope;                             expect "an unknown flag is a usage error" 64 no

echo "-- stderr hints (gh >= 2.105)"
# gh >= 2.105 prints a multi-line "gh event listen" hint on stderr when it detects an agent caller
# (AI_AGENT, CLAUDECODE, ...); the JSON stays on stdout. Folded into the variable with 2>&1, the hint
# came first and jq could not read it: every run died with a parse error before any verdict.
HINT='hint: if you need to wait for this pull request to be reviewed, merged, or closed before continuing, use this instead of polling:
    gh event listen --resource https://github.com/o/r/pull/50 --event com.github.pull_request.state.changed.v1
  - It prints the first event as a JSON line on stdout and exits; run it again to wait for the next one.'
pr 50 pass docs/x.md; printf '%s\n' "$HINT" > "$FX/hint-50"
run 50 $FAST;                           expect "a hint on stderr before the JSON does not break the read" 0 yes
expect_out "the tier is read despite the hint" "tier: low"
printf '%s\n' "$HINT" > "$FX/hint-99"
run 99;                                expect "an unreadable PR with a hint is still exit 1" 1 no
expect_out "gh's own error text is still shown" "no such pull request"
printf '%s\n' "$OUT" | grep -q "parse error" && bad "no jq parse error is printed" "$OUT" || ok "no jq parse error is printed"

echo "-- REST (e95s03)"
status_of() { printf '{"total_count":1,"statuses":[{"context":"ext","state":"%s"}]}\n' "$2" > "$FX/status-$1"; }
pr 70 pass docs/x.md; status_of 70 failure;  run 70 $FAST; expect "a failed commit status blocks beside a green check run" 1 no
pr 71 none docs/x.md; status_of 71 success;  run 71 $FAST; expect "a PR checked only by commit statuses merges" 0 yes
pr 72 pass docs/x.md; status_of 72 pending;  run 72 $FAST; expect "a pending commit status is waited for" 2 no
pr 73 pass docs/x.md; echo ERROR > "$FX/status-73"; run 73 $FAST; expect "unreadable statuses block the merge" 1 no
pr 74 pass docs/x.md; echo ERROR > "$FX/checks-74.0"; echo ERROR > "$FX/checks-74.last"
run 74 $FAST;                                expect "unreadable check runs block the merge" 1 no
pr 75 pass docs/x.md; echo '{"message":"odd"}' > "$FX/checks-75.0"; cp "$FX/checks-75.0" "$FX/checks-75.last"
run 75 $FAST;                                expect "an answer of an unknown shape blocks the merge" 1 no
pr 76 pass docs/x.md
checks_json pass | sed 's/"total_count":1/"total_count":2/' > "$FX/checks-76.0"; cp "$FX/checks-76.0" "$FX/checks-76.last"
checks_json fail | sed 's/"total_count":1/"total_count":2/' > "$FX/checks-76.page2"
run 76 $FAST;                                expect "a failure on the second page blocks" 1 no
echo '{"total_count":2,"check_runs":[]}' > "$FX/checks-76.page2"
run 76 $FAST;                                expect "a list shorter than its total_count blocks" 1 no
pr 77 pass docs/x.md;                        run 77 --delete-branch $FAST
expect "--delete-branch merges" 0 yes
if grep -qF "api -X DELETE repos/{owner}/{repo}/git/refs/heads/feat/x" "$GHLOG"; then ok "it deletes the remote branch"; else bad "it deletes the remote branch" "$(cat "$GHLOG")"; fi

checks_gate_tests
ci_lock_tests
finish
