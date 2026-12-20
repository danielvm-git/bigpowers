#!/usr/bin/env bash
# story: e94s02
# Tests for scripts/merge-pr.sh: the tier decides who merges. A fake `gh` on PATH records every call.
# Usage: test-merge-pr.sh [--checks-gate]
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
MERGE="$REPO_ROOT/scripts/merge-pr.sh"
ONLY="${1:-}"

pass_count=0
fail_count=0
OUT=""
CODE=0

ok() { echo "  PASS $1"; pass_count=$((pass_count + 1)); }
bad() { echo "  FAIL $1 ($2)"; fail_count=$((fail_count + 1)); }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FX="$TMP/fx"; BIN="$TMP/bin"; GHLOG="$TMP/gh.log"
mkdir -p "$FX" "$BIN"

# A fake gh: answers from fixtures and logs every call. It also serves the
# `gh api .../pulls/N/files` call, so the real classifier runs end to end.
cat > "$BIN/gh" <<'SHIM'
#!/usr/bin/env bash
echo "$*" >> "$GHLOG"
case "$1 $2" in
  "pr view")  cat "$FX/view-$3.json" 2>/dev/null || { echo "no such pull request" >&2; exit 1; } ;;
  "pr checks") echo "checks: $(cat "$FX/checks-$3.txt")"; exit "$(cat "$FX/checks-$3.code")" ;;
  "pr merge") echo "merged"; exit 0 ;;
  api*) n="$(printf '%s' "$2" | sed -E 's#.*/pulls/([0-9]+)/files.*#\1#')"; cat "$FX/files-$n.jsonl" ;;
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

# pr <n> <checks-code> <checks-text> <file>...: write the fixtures for one PR
pr() {
  local n="$1" code="$2" text="$3"; shift 3
  printf '{"baseRefName":"main","headRefOid":"%s","state":"OPEN","isDraft":false,"url":"https://github.com/o/r/pull/%s"}\n' "$SHA" "$n" > "$FX/view-$n.json"
  : > "$FX/files-$n.jsonl"
  for f in "$@"; do printf '{"f":"%s","p":null}\n' "$f" >> "$FX/files-$n.jsonl"; done
  echo "$code" > "$FX/checks-$n.code"; echo "$text" > "$FX/checks-$n.txt"
}

# run <args...>: from inside the clone, with the fake gh first on PATH
run() {
  : > "$GHLOG"; CODE=0
  OUT="$(cd "$CLONE" && PATH="$BIN:$PATH" FX="$FX" GHLOG="$GHLOG" bash "$MERGE" "$@" 2>&1)" || CODE=$?
}

# run_without_node <args...>: the classifier cannot start, so it gives no verdict at all
NONODE="$TMP/nonode"; mkdir -p "$NONODE"
for t in bash env jq git sed cat head dirname grep tr mktemp; do ln -s "$(command -v "$t")" "$NONODE/$t"; done
run_without_node() {
  : > "$GHLOG"; CODE=0
  OUT="$(cd "$CLONE" && PATH="$BIN:$NONODE" FX="$FX" GHLOG="$GHLOG" bash "$MERGE" "$@" 2>&1)" || CODE=$?
}

merged() { grep -q '^pr merge' "$GHLOG"; }

expect() {
  local label="$1" want_code="$2" want_merge="$3"
  local did=no; merged && did=yes
  if [ "$CODE" -eq "$want_code" ] && [ "$did" = "$want_merge" ]; then ok "$label"; else bad "$label" "exit $CODE (want $want_code), merged=$did (want $want_merge): $OUT"; fi
}

expect_out() {
  if printf '%s' "$OUT" | grep -q -- "$2"; then ok "$1"; else bad "$1" "no '$2' in: $OUT"; fi
}

checks_gate_tests() {
  echo "-- checks gate"
  pr 20 1 "build fail" docs/x.md;         run 20; expect "a failed check blocks a low PR" 1 no
  expect_out "the block names the checks" "checks"
  pr 21 8 "build pending" docs/x.md;      run 21; expect "a pending check blocks a low PR" 1 no
  pr 22 0 "all pass" skills/a/SKILL.md;   run 22; expect "a medium PR with green checks merges" 0 yes
}

if [ "$ONLY" = "--checks-gate" ]; then
  echo "=== merge-pr checks gate (e94s02) ==="
  checks_gate_tests
  echo ""; echo "=== Summary: $pass_count passed, $fail_count failed ==="
  [ "$fail_count" -eq 0 ]; exit $?
fi
[ -z "$ONLY" ] || { echo "unknown option: $ONLY" >&2; exit 2; }

echo "=== merge-pr (e94s02) ==="
echo "-- the tier decides"
pr 7 0 "all pass" hooks/pre-tool-use.sh;  run 7
expect "a high PR is handed to the human" 3 no
expect_out "the handoff names the rule" "hooks"
expect_out "the handoff gives the human's command" "gh pr merge 7 --squash"
pr 8 0 "all pass" docs/x.md;              run 8
expect "a low PR with green checks merges" 0 yes
if grep -q "^pr merge 8 --squash --match-head-commit $SHA" "$GHLOG"; then ok "the merge is a squash pinned to the verified head"; else bad "the merge is a squash pinned to the verified head" "$(cat "$GHLOG")"; fi
pr 9 0 "all pass" docs/x.md;              run 9 --dry-run
expect "--dry-run never merges" 0 no
expect_out "--dry-run says what it would do" "would merge"
expect_out "--dry-run shows the tier" "low"
pr 10 0 "all pass" brand/new/file.txt;    run 10
expect "an unknown path is handed to the human" 3 no

echo "-- fail closed"
printf '{"baseRefName":"nobranch","headRefOid":"%s","state":"OPEN","isDraft":false,"url":"u"}\n' "$SHA" > "$FX/view-11.json"
: > "$FX/files-11.jsonl"; printf '{"f":"docs/x.md","p":null}\n' > "$FX/files-11.jsonl"; echo 0 > "$FX/checks-11.code"; echo ok > "$FX/checks-11.txt"
run 11
expect "a base without a readable policy is handed to the human" 3 no
( cd "$CLONE" && sed -i.bak 's#^  - name: hooks#  - name: hooks-old#; s#^    tier: high#    tier: low#' specs/risk-paths.yaml && rm -f specs/risk-paths.yaml.bak )
pr 12 0 "all pass" hooks/pre-tool-use.sh; run 12
expect "a loosened working-tree policy does not lower the tier" 3 no
( cd "$CLONE" && git checkout -q -- specs/risk-paths.yaml )

pr 15 0 "all pass" docs/x.md;           run_without_node 15
expect "no verdict from the classifier is handed to the human" 3 no

echo "-- the PR itself"
printf '{"baseRefName":"main","headRefOid":"%s","state":"CLOSED","isDraft":false,"url":"u"}\n' "$SHA" > "$FX/view-13.json"
: > "$FX/files-13.jsonl"; echo 0 > "$FX/checks-13.code"; echo ok > "$FX/checks-13.txt"
run 13; expect "a closed PR is not merged" 1 no
printf '{"baseRefName":"main","headRefOid":"%s","state":"OPEN","isDraft":true,"url":"u"}\n' "$SHA" > "$FX/view-14.json"
: > "$FX/files-14.jsonl"; echo 0 > "$FX/checks-14.code"; echo ok > "$FX/checks-14.txt"
run 14; expect "a draft PR is not merged" 1 no
run 99; expect "an unreadable PR is not merged" 1 no

echo "-- usage"
run abc;  expect "a non-numeric PR is a usage error" 64 no
run;      expect "no PR is a usage error" 64 no
run 8 --nope; expect "an unknown flag is a usage error" 64 no

checks_gate_tests

echo ""
echo "=== Summary: $pass_count passed, $fail_count failed ==="
[ "$fail_count" -eq 0 ]
