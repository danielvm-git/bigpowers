#!/usr/bin/env bash
# story: e96s02 e96s04 BUG-2026-12-29-record-merge-blocked-trigger
# Tests for scripts/record-at-merge.sh: a fake gh serves two merged stories from fixtures, and
# a local bare origin receives the metrics branch. Usage: test-record-at-merge.sh [--gates]
set -uo pipefail

SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
export FX="$TMP/fx" GITHUB_REPOSITORY=o/r
fails=0

check() { # $1 label, $2 expected, $3 actual
  if [ "$2" = "$3" ]; then echo "  PASS $1"; else echo "  FAIL $1 (expected '$2', got '$3')"; fails=$((fails + 1)); fi
}

mkdir -p "$FX" "$TMP/bin"
cat > "$TMP/bin/gh" <<'SHIM'
#!/usr/bin/env bash
[ "$1" = api ] || exit 99
path="${2%%\?*}"
f="$FX/$(printf '%s' "${path#repos/o/r/}" | tr '/' '_').json"
[ -f "$f" ] || { echo "HTTP 404: $2" >&2; exit 1; }
cat "$f"
SHIM
chmod +x "$TMP/bin/gh"
export PATH="$TMP/bin:$PATH"

pr_json() { # $1 number, $2 merged_at, $3 title
  printf '{"number":%s,"merged_at":"%s","title":"%s","head":{"ref":"feat/x"},"user":{"login":"me"}}' "$1" "$2" "$3"
}
commit_json() { # $1 sha, $2 date, $3 message (JSON-escaped)
  printf '{"sha":"%s","commit":{"message":"%s","author":{"date":"%s"},"committer":{"date":"%s"}}}' "$1" "$3" "$2" "$2"
}

# PR 1 (e01s01): gate goes red after the first commit, then one fix commit goes green.
pr_json 1 2026-01-01T12:00:00Z "feat: a" > "$FX/pulls_1.json"
echo "[$(commit_json a1 2026-01-01T10:00:00Z 'feat: a\n\nStory: e01s01'),$(commit_json a2 2026-01-01T11:00:00Z 'fix: a')]" > "$FX/pulls_1_commits.json"
echo '{"check_runs":[{"name":"sync","conclusion":"failure","completed_at":"2026-01-01T10:10:00Z"},{"name":"lint","conclusion":"cancelled","completed_at":"2026-01-01T10:05:00Z"}]}' > "$FX/commits_a1_check-runs.json"
echo '{"check_runs":[{"name":"sync","conclusion":"success","completed_at":"2026-01-01T11:10:00Z"}]}' > "$FX/commits_a2_check-runs.json"
echo '[]' > "$FX/pulls_1_reviews.json"; echo '[]' > "$FX/issues_1_events.json"

# PR 2 (e01s02): force-pushed, so rework cannot be measured.
pr_json 2 2026-01-02T10:30:00Z "feat: b" > "$FX/pulls_2.json"
echo "[$(commit_json b1 2026-01-02T10:00:00Z 'feat: b\n\nStory: e01s02')]" > "$FX/pulls_2_commits.json"
echo '{"check_runs":[]}' > "$FX/commits_b1_check-runs.json"
echo '[]' > "$FX/pulls_2_reviews.json"; echo '[{"event":"head_ref_force_pushed"}]' > "$FX/issues_2_events.json"

# PR 3 names no story.
pr_json 3 2026-01-03T10:00:00Z "chore: c" > "$FX/pulls_3.json"
echo "[$(commit_json c1 2026-01-03T09:00:00Z 'chore: c')]" > "$FX/pulls_3_commits.json"
echo '[{"number":3,"merged_at":"x"},{"number":2,"merged_at":"x"},{"number":9,"merged_at":null}]' > "$FX/pulls.json"

git init -q --bare -b main "$TMP/origin.git"
git clone -q "$TMP/origin.git" "$TMP/clone" 2>/dev/null
cd "$TMP/clone" || exit 1
echo seed > seed && git add seed && git commit -q -m "chore: seed" && git push -q origin HEAD:main
MAIN_BEFORE="$(git ls-remote origin main | cut -f1)"

ledger() { git fetch -q origin metrics && git show FETCH_HEAD:specs/metrics/merge-ledger.jsonl; }
field() { # $1 story, $2 JS expression over the row
  ledger | node -e 'const r=require("fs").readFileSync(0,"utf8").trim().split("\n").map(JSON.parse).find(x=>x.story===process.argv[1]);console.log(JSON.stringify(eval(process.argv[2])))' "$1" "$2"
}

bash "$SCRIPTS/record-at-merge.sh" --publish --pr 1 >/dev/null || fails=$((fails + 1))

if [ "${1:-}" = "--gates" ]; then
  check "failed runs are counted per gate, cancelled ones not" '{"sync":1}' "$(field e01s01 r.gate_failures)"
  bash "$SCRIPTS/record-at-merge.sh" --publish --pr 2 >/dev/null || fails=$((fails + 1))
  check "a PR that never failed counts zero gates" '{}' "$(field e01s02 r.gate_failures)"
  rm "$FX/commits_b1_check-runs.json"
  bash "$SCRIPTS/record-at-merge.sh" --ledger "$TMP/l.jsonl" --pr 2 >/dev/null || fails=$((fails + 1))
  check "unreadable check runs are null with a reason" 'null true' \
    "$(node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1]));console.log(r.gate_failures, /404/.test(r.reasons.gate_failures))' "$TMP/l.jsonl")"
else
  check "lead time is first commit to merge" 120 "$(field e01s01 r.lead_time_minutes)"
  check "rework counts commits after the first red check" 1 "$(field e01s01 r.rework_commits)"
  bash "$SCRIPTS/record-at-merge.sh" --publish --pr 1 --recent 20 >/dev/null || fails=$((fails + 1))
  check "the second story is picked up by --recent" 30 "$(field e01s02 r.lead_time_minutes)"
  check "unmeasurable rework is null" null "$(field e01s02 r.rework_commits)"
  check "and says why" '"force-pushed: earlier commits are gone"' "$(field e01s02 r.reasons.rework_commits)"
  bash "$SCRIPTS/record-at-merge.sh" --publish --pr 1 --recent 20 >/dev/null
  check "one row per story, none twice or without a story" 2 "$(ledger | wc -l | tr -d ' ')"
  check "main is never pushed" "$MAIN_BEFORE" "$(git ls-remote origin main | cut -f1)"
  check "no worktree is left behind" 1 "$(git worktree list | wc -l | tr -d ' ')"
  # GitHub blocks pull_request_target in public repositories: the run dies at startup.
  WORKFLOW="$SCRIPTS/../.github/workflows/record-merge.yml"
  check "the workflow does not use a blocked trigger" 0 "$(grep -c '^  pull_request_target:' "$WORKFLOW")"
  check "the workflow runs on every push to main" 1 "$(grep -A1 '^  push:' "$WORKFLOW" | grep -c 'branches: \[main\]')"
fi

[ "$fails" -eq 0 ] && { echo "record-at-merge: all tests passed"; exit 0; }
echo "record-at-merge: $fails failed"; exit 1
