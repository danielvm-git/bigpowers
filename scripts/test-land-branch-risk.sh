#!/usr/bin/env bash
# story: e94s04
# land-branch.sh (solo-local integrate) must respect the merge tier: a high-risk branch needs a human
# at a terminal who types the branch name. An agent has no TTY, so it stops.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
LAND="$REPO_ROOT/scripts/land-branch.sh"

pass_count=0
fail_count=0
ok() { echo "  PASS $1"; pass_count=$((pass_count + 1)); }
bad() { echo "  FAIL $1 ($2)"; fail_count=$((fail_count + 1)); }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
HAVE_PTY=no; command -v python3 >/dev/null 2>&1 && HAVE_PTY=yes

# new_repo <name> [no-policy]: a primary checkout whose origin/main holds the real policy
new_repo() {
  local name="$1" origin="$TMP/$1.git" repo="$TMP/$1"
  git init -q --bare -b main "$origin"
  git clone -q "$origin" "$repo" 2>/dev/null
  (
    cd "$repo" && git config user.email t@t && git config user.name t
    mkdir -p specs docs hooks
    [ "${2:-}" = no-policy ] || cp "$REPO_ROOT/specs/risk-paths.yaml" specs/
    echo base > docs/readme.md && git add . && git commit -q -m "chore: base" && git push -q origin HEAD:main
  )
  echo "$repo"
}

# feature <repo> <branch> <file>: a feature branch that adds one file
feature() {
  (
    cd "$1" && git checkout -q -b "$2" main
    mkdir -p "$(dirname "$3")"; echo "change" > "$3"
    git add . && git commit -q -m "feat: change $3" && git checkout -q main
  )
}

main_sha() { git -C "$1" rev-parse main; }

# land <repo> <branch>: no TTY (stdin is /dev/null), like an agent
land() {
  CODE=0
  OUT="$(cd "$1" && env -u GIT_BIGPOWERS_LAND bash "$LAND" "$2" "feat(x): land $2" --skip-verify < /dev/null 2>&1)" || CODE=$?
}

# pty_run <typed> <command...>: run on a pseudo-terminal and type <typed> + Enter when the prompt appears,
# as a person would. (script(1) with piped input injects control characters on macOS.)
pty_run() {
  perl -e 'alarm 90; exec @ARGV' python3 -c '
import os, pty, sys
typed, argv = sys.argv[1], sys.argv[2:]
pid, fd = pty.fork()
if pid == 0:
    os.execvp(argv[0], argv)
out, sent = b"", False
while True:
    try:
        chunk = os.read(fd, 4096)
    except OSError:
        break
    if not chunk:
        break
    out += chunk
    if not sent and b"Type the branch name" in out:
        os.write(fd, (typed + "\n").encode())
        sent = True
_, st = os.waitpid(pid, 0)
sys.stdout.write(out.decode(errors="replace"))
sys.exit(os.WEXITSTATUS(st) if os.WIFEXITED(st) else 1)
' "$@"
}

# land_tty <repo> <branch> <typed>: a human at a terminal who types <typed>
land_tty() {
  CODE=0
  OUT="$(cd "$1" && unset GIT_BIGPOWERS_LAND && pty_run "$3" bash "$LAND" "$2" "feat(x): land $2" --skip-verify 2>&1)" || CODE=$?
}

landed() { [ "$(main_sha "$1")" != "$2" ]; }

echo "=== land-branch respects the merge tier (e94s04) ==="

echo "-- no TTY, like an agent"
R="$(new_repo low)"; feature "$R" docs-only docs/new.md; before="$(main_sha "$R")"
land "$R" docs-only
if [ "$CODE" -eq 0 ] && landed "$R" "$before"; then ok "a low-risk branch lands without a prompt"; else bad "a low-risk branch lands without a prompt" "exit $CODE: $OUT"; fi

R="$(new_repo high)"; feature "$R" guard-change hooks/new.sh; before="$(main_sha "$R")"
land "$R" guard-change
if [ "$CODE" -ne 0 ] && ! landed "$R" "$before" && printf '%s' "$OUT" | grep -qi "human"; then ok "a high-risk branch is refused without a TTY and says a human is needed"; else bad "a high-risk branch is refused without a TTY" "exit $CODE, landed=$(landed "$R" "$before" && echo yes || echo no): $OUT"; fi
if git -C "$R" show-ref --verify --quiet refs/heads/guard-change; then ok "the refused branch is left in place"; else bad "the refused branch is left in place" "gone"; fi
if printf '%s' "$OUT" | grep -q "hooks/new.sh"; then ok "the refusal names the file that made it high"; else bad "the refusal names the file that made it high" "$OUT"; fi

R="$(new_repo unknown)"; feature "$R" odd brand/new/file.txt; before="$(main_sha "$R")"
land "$R" odd
if [ "$CODE" -ne 0 ] && ! landed "$R" "$before"; then ok "an unknown path is refused without a TTY"; else bad "an unknown path is refused without a TTY" "exit $CODE: $OUT"; fi

R="$(new_repo nopolicy no-policy)"; feature "$R" docs-only docs/new.md; before="$(main_sha "$R")"
land "$R" docs-only
if [ "$CODE" -ne 0 ] && ! landed "$R" "$before"; then ok "a base without a policy is refused without a TTY"; else bad "a base without a policy is refused without a TTY" "exit $CODE: $OUT"; fi

# An agent could pipe the confirmation: stdin is then not a terminal, so it must still be refused.
R="$(new_repo piped)"; feature "$R" guard-change hooks/new.sh; before="$(main_sha "$R")"
CODE=0
OUT="$(cd "$R" && printf 'guard-change\n' | env -u GIT_BIGPOWERS_LAND bash "$LAND" guard-change "feat(x): land it" --skip-verify 2>&1)" || CODE=$?
if [ "$CODE" -ne 0 ] && ! landed "$R" "$before"; then ok "a confirmation piped to a script without a terminal is refused"; else bad "a confirmation piped to a script without a terminal is refused" "exit $CODE: $OUT"; fi

# A classifier that gives no verdict at all (node missing) must read as high, not as low.
NONODE="$TMP/nonode"; mkdir -p "$NONODE"
for t in bash env jq git sed cat head dirname grep tr mktemp cut awk basename sort wc ls mkdir date; do
  p="$(command -v "$t" || true)"; [ -n "$p" ] && ln -s "$p" "$NONODE/$t"
done
R="$(new_repo novelict)"; feature "$R" docs-only docs/new.md; before="$(main_sha "$R")"
CODE=0
OUT="$(cd "$R" && env -u GIT_BIGPOWERS_LAND PATH="$NONODE" bash "$LAND" docs-only "feat(x): land it" --skip-verify < /dev/null 2>&1)" || CODE=$?
if [ "$CODE" -ne 0 ] && ! landed "$R" "$before" && printf '%s' "$OUT" | grep -qi "human"; then ok "a classifier that gives no verdict is treated as high"; else bad "a classifier that gives no verdict is treated as high" "exit $CODE: $OUT"; fi

echo "-- the branch cannot loosen its own policy"
R="$(new_repo sneaky)"
(
  cd "$R" && git checkout -q -b loosen main
  perl -pi -e 's/^    tier: high/    tier: low/' specs/risk-paths.yaml
  echo "change" > hooks/new.sh && git add . && git commit -q -m "feat: loosen the policy and add a hook"
)
before="$(main_sha "$R")"
land "$R" loosen   # run with the loosened branch still checked out
if [ "$CODE" -ne 0 ] && ! landed "$R" "$before" && printf '%s' "$OUT" | grep -qi "human"; then ok "a branch that loosens the policy is still judged by the base policy"; else bad "a branch that loosens the policy is still judged by the base policy" "exit $CODE: $OUT"; fi

# The branch is pinned to one commit: moving it while the gates run must not land commits that were
# never judged (review round 4). The repo's compliance script moves the low branch to a high-risk tip.
R="$(new_repo pinned)"; feature "$R" docs-only docs/new.md
(
  cd "$R" && git checkout -q -b risky docs-only && mkdir -p hooks && echo x > hooks/new.sh \
    && git add . && git commit -q -m "feat: risky" && git checkout -q main
  printf '{"scripts":{"compliance":"git branch -f docs-only risky"}}\n' > package.json
  git add package.json && git commit -q -m "chore: gate" && git push -q origin HEAD:main
  git rebase -q main docs-only 2>/dev/null; git rebase -q docs-only risky 2>/dev/null; git checkout -q main
)
before="$(main_sha "$R")"
CODE=0
OUT="$(cd "$R" && env -u GIT_BIGPOWERS_LAND bash "$LAND" docs-only "feat(x): land it" < /dev/null 2>&1)" || CODE=$?
if [ "$CODE" -eq 0 ] && landed "$R" "$before" && ! git -C "$R" cat-file -e main:hooks/new.sh 2>/dev/null \
  && git -C "$R" cat-file -e main:docs/new.md 2>/dev/null; then
  ok "a branch moved while the gates run lands only the commit that was judged"
else
  bad "a branch moved while the gates run lands only the commit that was judged" "exit $CODE: $OUT"
fi

echo "-- a human at a terminal"
if [ "$HAVE_PTY" = yes ]; then
  R="$(new_repo ttyok)"; feature "$R" guard-change hooks/new.sh; before="$(main_sha "$R")"
  land_tty "$R" guard-change guard-change
  if landed "$R" "$before"; then ok "typing the branch name lets a high-risk branch land"; else bad "typing the branch name lets a high-risk branch land" "exit $CODE: $OUT"; fi
  R="$(new_repo ttybad)"; feature "$R" guard-change hooks/new.sh; before="$(main_sha "$R")"
  land_tty "$R" guard-change yes
  if [ "$CODE" -ne 0 ] && ! landed "$R" "$before" && printf '%s' "$OUT" | grep -q "did not match"; then ok "typing anything else is refused as a mismatch and does not land it"; else bad "typing anything else is refused as a mismatch" "exit $CODE: $OUT"; fi
else
  echo "  SKIP the TTY cases: no python3 on this machine"
fi

echo ""
echo "=== Summary: $pass_count passed, $fail_count failed ==="
[ "$fail_count" -eq 0 ]
