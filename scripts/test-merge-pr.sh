#!/usr/bin/env bash
# story: e94s02 e94s03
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

# A fake gh that behaves like a Claude Code cloud session: GraphQL is refused, so every `gh pr`
# call fails, and only REST (`gh api`) answers. It serves the fixtures as REST bodies and logs every
# call. The pull request, its check runs and its commit statuses come from the same fixtures the
# GraphQL-era tests used, so each case is the one that was already tested. `pr merge` is a PUT to
# .../pulls/N/merge; a merge-N.fail fixture makes it answer 409 like GitHub does for a moved head.
cat > "$BIN/gh" <<'SHIM'
#!/usr/bin/env bash
echo "$*" >> "$GHLOG"
counter() { local f="$FX/$1-$2"; local c; c="$(cat "$f" 2>/dev/null || echo 0)"; echo $((c + 1)) > "$f"; echo "$c"; }
if [ "$1" = pr ]; then
  echo "GraphQL: Resource not accessible by integration (HTTP 403)" >&2; exit 1
fi
[ "$1" = api ] || { echo "unexpected gh call: $*" >&2; exit 99; }
path=""; method=GET
for a in "$@"; do case "$a" in repos/*) path="$a" ;; esac; done
[ "$2" != -X ] || method="$3"
case "$method $path" in
  GET*/pulls/*/files*)
    n="$(printf '%s' "$path" | sed -E 's#.*/pulls/([0-9]+)/files.*#\1#')"; cat "$FX/files-$n.jsonl" ;;
  GET*/pulls/*)
    n="${path##*/pulls/}"; n="${n%%[?/]*}"
    c="$(counter views "$n")"
    f="$FX/view-$n.$c.json"; [ -f "$f" ] || f="$FX/view-$n.json"   # view-N.<call>.json overrides one call
    [ ! -f "$FX/hint-$n" ] || cat "$FX/hint-$n" >&2                  # gh >= 2.105: the agent hint, on stderr
    if [ ! -f "$f" ]; then echo "gh: Not Found (HTTP 404)" >&2; exit 1; fi
    jq -c '{number: 0, state: (.state | ascii_downcase), draft: .isDraft, html_url: .url,
            base: {ref: .baseRefName, repo: {full_name: "o/r"}}, head: {sha: .headRefOid, ref: "feature/x", repo: {full_name: "o/r"}}}' < "$f"
    echo "$n" > "$FX/sha-$(jq -r .headRefOid < "$f")" ;;
  GET*/commits/*/check-runs*)
    sha="${path#*/commits/}"; sha="${sha%%/*}"; n="$(cat "$FX/sha-$sha" 2>/dev/null || echo 0)"
    c="$(counter polls "$n")"
    f="$FX/checks-$n.$c"; [ -f "$f" ] || f="$FX/checks-$n.last"
    body="$(cat "$f" 2>/dev/null || echo NONE)"
    if [ "$body" = NONE ]; then echo '{"total_count":0,"check_runs":[]}'; exit 0; fi
    # fixture buckets -> REST: pending is not completed; any bucket gh does not know becomes an odd conclusion
    jq -c '{total_count: length, check_runs: [.[] | {name, status: (if .bucket == "pending" then "in_progress" else "completed" end),
        conclusion: (if .bucket == "pass" then "success" elif .bucket == "fail" then "failure" elif .bucket == "cancel" then "cancelled"
                     elif .bucket == "skipping" then "skipped" elif .bucket == "pending" then null else .bucket end)}]}' <<<"$body" ;;
  GET*/commits/*/status*)
    sha="${path#*/commits/}"; sha="${sha%%/*}"; n="$(cat "$FX/sha-$sha" 2>/dev/null || echo 0)"
    if [ -f "$FX/status-$n" ]; then cat "$FX/status-$n"; else echo '{"total_count":0,"statuses":[]}'; fi ;;
  PUT*/pulls/*/merge)
    n="${path##*/pulls/}"; n="${n%%/*}"
    if [ -f "$FX/merge-$n.fail" ]; then echo "gh: Head branch was modified. Review and try the merge again. (HTTP 409)" >&2; exit 1; fi
    echo '{"merged":true,"message":"Pull Request successfully merged"}'; exit 0 ;;
  DELETE*/git/refs/heads/*) exit 0 ;;
  *) echo "unexpected gh call: $*" >&2; exit 99 ;;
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

# checks_json <spec>: spec is buckets joined by "+", or "none"
checks_json() {
  if [ "$1" = none ]; then echo NONE; return; fi
  local out="[" i=0 b first=1
  local IFS='+'
  for b in $1; do i=$((i + 1)); [ $first -eq 1 ] || out="$out,"; first=0; out="$out{\"name\":\"c$i\",\"bucket\":\"$b\"}"; done
  echo "$out]"
}

# seq_checks <n> <spec>...: one spec per poll; the last one repeats
seq_checks() {
  local n="$1" i=0 spec; shift
  for spec in "$@"; do checks_json "$spec" > "$FX/checks-$n.$i"; checks_json "$spec" > "$FX/checks-$n.last"; i=$((i + 1)); done
}

# pr <n> <checks-spec> <file>...: fixtures for one open, non-draft PR
pr() {
  local n="$1" spec="$2"; shift 2
  printf '{"baseRefName":"main","headRefOid":"%s","state":"OPEN","isDraft":false,"url":"https://github.com/o/r/pull/%s"}\n' "$SHA" "$n" > "$FX/view-$n.json"
  : > "$FX/files-$n.jsonl"
  local f; for f in "$@"; do printf '{"f":"%s","p":null}\n' "$f" >> "$FX/files-$n.jsonl"; done
  seq_checks "$n" "$spec"
}

# pr_state <n> <state> <draft>: an existing-style PR that is closed or a draft
pr_state() {
  printf '{"baseRefName":"main","headRefOid":"%s","state":"%s","isDraft":%s,"url":"u"}\n' "$SHA" "$2" "$3" > "$FX/view-$1.json"
  : > "$FX/files-$1.jsonl"; seq_checks "$1" pass
}

run() {
  : > "$GHLOG"; CODE=0
  OUT="$(cd "$CLONE" && PATH="$BIN:$PATH" FX="$FX" GHLOG="$GHLOG" bash "$MERGE" "$@" 2>&1)" || CODE=$?
}

# run_without_node: the classifier cannot start, so it gives no verdict at all
NONODE="$TMP/nonode"; mkdir -p "$NONODE"
for t in bash env jq git sed cat head dirname grep tr mktemp sleep; do ln -s "$(command -v "$t")" "$NONODE/$t"; done
run_without_node() {
  : > "$GHLOG"; CODE=0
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
  : > "$GHLOG"; CODE=0
  OUT="$(cd "$CLONE" && PATH="$JQ_LAX:$BIN:$PATH" FX="$FX" GHLOG="$GHLOG" bash "$MERGE" "$@" 2>&1)" || CODE=$?
}

merged() { grep -q 'PUT repos/.*/pulls/[0-9]*/merge' "$GHLOG"; }
polls() { grep -c 'commits/.*/check-runs' "$GHLOG" || true; }

expect() {
  local label="$1" want_code="$2" want_merge="$3"
  local did=no; merged && did=yes
  if [ "$CODE" -eq "$want_code" ] && [ "$did" = "$want_merge" ]; then ok "$label"; else bad "$label" "exit $CODE (want $want_code), merged=$did (want $want_merge): $OUT"; fi
}

# expect_attempt <label> <code>: the merge call was made once and refused, so only the exit code is judged
expect_attempt() {
  if [ "$CODE" -eq "$2" ] && [ "$(grep -c 'PUT repos/.*/pulls/[0-9]*/merge' "$GHLOG")" -eq 1 ]; then ok "$1"; else bad "$1" "exit $CODE (want $2), merge calls $(grep -c 'PUT repos/.*/pulls/[0-9]*/merge' "$GHLOG"): $OUT"; fi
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
  printf '[{"name":"evil\\u001b[31mred","bucket":"fail"}]\n' > "$FX/checks-47.0"; cp "$FX/checks-47.0" "$FX/checks-47.last"
  run 47 $FAST; expect "a failed check with a hostile name still blocks" 1 no
  if printf '%s' "$OUT" | grep -q $'\x1b'; then bad "a check name cannot carry control characters to the terminal" "$OUT"; else ok "a check name cannot carry control characters to the terminal"; fi
  pr 39 mystery docs/x.md;                  run 39 $FAST; expect "an unknown check bucket blocks" 1 no
  pr 40 pass docs/x.md
  printf '{"baseRefName":"main","headRefOid":"%s","state":"OPEN","isDraft":false,"url":"u"}\n' "$MOVED" > "$FX/view-40.1.json"
  run 40 $FAST;                             expect "a head that moved after the checks is exit 5, no merge" 5 no
  expect_out "the message names the moved head" "moved"
  pr 41 pass docs/x.md; : > "$FX/merge-41.fail"
  printf '{"baseRefName":"main","headRefOid":"%s","state":"OPEN","isDraft":false,"url":"u"}\n' "$MOVED" > "$FX/view-41.2.json"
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
if grep -q "PUT repos/{owner}/{repo}/pulls/8/merge" "$GHLOG" && grep -q "merge_method=squash" "$GHLOG" && grep -q "sha=$SHA" "$GHLOG"; then ok "the merge is a squash pinned to the verified head"; else bad "the merge is a squash pinned to the verified head" "$(cat "$GHLOG")"; fi
if grep -q '^pr ' "$GHLOG"; then bad "no gh pr (GraphQL) call is made" "$(grep '^pr ' "$GHLOG")"; else ok "no gh pr (GraphQL) call is made"; fi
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
  : > "$GHLOG"; CODE=0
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
printf '{"baseRefName":"nobranch","headRefOid":"%s","state":"OPEN","isDraft":false,"url":"u"}\n' "$SHA" > "$FX/view-11.json"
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
pr_state 13 CLOSED false;                 run 13; expect "a closed PR is not merged" 1 no
pr_state 14 OPEN true;                    run 14; expect "a draft PR is not merged" 1 no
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
expect_out "gh's own error text is still shown" "Not Found"
printf '%s\n' "$OUT" | grep -q "parse error" && bad "no jq parse error is printed" "$OUT" || ok "no jq parse error is printed"

checks_gate_tests
ci_lock_tests
finish
