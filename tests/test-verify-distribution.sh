#!/usr/bin/env bash
# story: BUG-2026-11-06-install-multi-channel-collisions
# story: e95s04
# Guard for issue #208: verify-distribution.sh must detect when more than one
# install channel owns pi, and report clean when exactly one is present. The
# real symptom was 80 skill-name collisions per start from four overlapping
# roots; the check names each channel and fails on overlap.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERIFY="$REPO_ROOT/scripts/verify-distribution.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

pass=0
fail=0
ok()  { printf 'ok   %s\n' "$1"; pass=$((pass + 1)); }
bad() { printf 'FAIL %s\n' "$1"; fail=$((fail + 1)); }

# Fixture: a fake pi agent dir under a fake HOME, so the check never reads the
# real machine state.
run() {
  mkdir -p "$WORK/project"
  (cd "$WORK/project" && HOME="$WORK/home" bash "$VERIFY" "$@" 2>&1)
}

# T1 — a clean HOME (no channels) reports clean.
mkdir -p "$WORK/home"
OUT="$(run)"
if printf '%s' "$OUT" | grep -q "clean"; then
  ok "T1 clean HOME reports clean"
else
  bad "T1 got: $(printf '%s' "$OUT" | tr '\n' ' ')"
fi

# T2 — package channel only reports clean.
mkdir -p "$WORK/home/.pi/agent"
printf '{"packages":["npm:bigpowers"]}\n' > "$WORK/home/.pi/agent/settings.json"
OUT="$(run)"
if printf '%s' "$OUT" | grep -q "clean" && printf '%s' "$OUT" | grep -q "package channel"; then
  ok "T2 package-only reports clean and names the channel"
else
  bad "T2 got: $(printf '%s' "$OUT" | tr '\n' ' ')"
fi

# T3 — package + symlink channels conflict, and --strict exits 1.
mkdir -p "$WORK/home/.pi/agent/skills"
mkdir -p "$WORK/node_modules/bigpowers/skills/survey-context"
printf -- '---\nname: survey-context\ndescription: x\n---\nbody\n' > "$WORK/node_modules/bigpowers/skills/survey-context/SKILL.md"
ln -s "$WORK/node_modules/bigpowers/skills/survey-context" "$WORK/home/.pi/agent/skills/survey-context"
set +e
OUT="$(run --strict)"
STATUS=$?
set -e
if [ "$STATUS" -ne 0 ] && printf '%s' "$OUT" | grep -q "package channel and the global symlink channel"; then
  ok "T3 package+symlink conflict detected, --strict exits 1"
else
  bad "T3 status=$STATUS out=$(printf '%s' "$OUT" | tr '\n' ' ')"
fi

# T4 — symlink-only reports clean (package removed).
printf '{"packages":["npm:pi-web-access"]}\n' > "$WORK/home/.pi/agent/settings.json"
OUT="$(run)"
if printf '%s' "$OUT" | grep -q "clean" && printf '%s' "$OUT" | grep -q "symlink channel"; then
  ok "T4 symlink-only reports clean"
else
  bad "T4 got: $(printf '%s' "$OUT" | tr '\n' ' ')"
fi

# T5 — e95s04: a host other than pi with two different copies; `bigpowers setup --verify` names both.
rm -rf "$WORK/home" "$WORK/project"
copy() { mkdir -p "$1/bigpowers/skills/plan-work"; printf 'x\n' > "$1/bigpowers/skills/plan-work/SKILL.md"; }
copy "$WORK/a"; copy "$WORK/b"
mkdir -p "$WORK/home/.claude/skills" "$WORK/project/.claude/skills"
ln -s "$WORK/a/bigpowers/skills/plan-work" "$WORK/home/.claude/skills/plan-work"
ln -s "$WORK/b/bigpowers/skills/plan-work" "$WORK/project/.claude/skills/plan-work"
setup_verify() { (cd "$WORK/project" && HOME="$WORK/home" node "$REPO_ROOT/bin/bigpowers.js" setup --verify 2>&1); }
set +e; OUT="$(setup_verify)"; STATUS=$?; set -e
if [ "$STATUS" -eq 1 ] && printf '%s' "$OUT" | grep -q "CONFLICT: claude" \
  && printf '%s' "$OUT" | grep -qF "$WORK/home/.claude/skills/plan-work" \
  && printf '%s' "$OUT" | grep -qF "$WORK/project/.claude/skills/plan-work"; then
  ok "T5 setup --verify names both claude copies and exits 1"
else
  bad "T5 status=$STATUS out=$(printf '%s' "$OUT" | tr '\n' ' ')"
fi

# T6 — two links to one real skill are one copy.
ln -sfn "$WORK/a/bigpowers/skills/plan-work" "$WORK/project/.claude/skills/plan-work"
set +e; OUT="$(setup_verify)"; STATUS=$?; set -e
if [ "$STATUS" -eq 0 ] && printf '%s' "$OUT" | grep -q "no duplicate copies"; then
  ok "T6 one real copy reached twice is not a duplicate"
else
  bad "T6 status=$STATUS out=$(printf '%s' "$OUT" | tr '\n' ' ')"
fi

# T7 — a whole-catalog host (dir-link) is compared as one entry.
mkdir -p "$WORK/home/.cursor" "$WORK/project/.cursor/rules"
mkdir -p "$WORK/a/bigpowers/.cursor/rules"
ln -s "$WORK/a/bigpowers/.cursor/rules" "$WORK/home/.cursor/rules"
mv "$WORK/project" "$WORK/bigpowers"; ln -s "$WORK/bigpowers" "$WORK/project"
set +e; OUT="$(setup_verify)"; STATUS=$?; set -e
if [ "$STATUS" -eq 1 ] && printf '%s' "$OUT" | grep -q "CONFLICT: cursor"; then
  ok "T7 cursor rules in two places are reported"
else
  bad "T7 status=$STATUS out=$(printf '%s' "$OUT" | tr '\n' ' ')"
fi

printf '\n%s\n' "$( [ "$fail" -eq 0 ] && echo "PASS: $pass/$((pass + fail)) distribution-verify checks" || echo "FAIL: $fail of $((pass + fail)) checks" )"
[ "$fail" -eq 0 ] || exit 1
