#!/usr/bin/env bash
# story: e95s04
# test-verify-leftovers.sh — `bigpowers setup --verify` exists and names the leftover duplicate
# copies of EVERY host in distribution-targets.yaml, not only pi (GH #214 acceptance, GH #216).
#
# A leftover is a copy standing where bigpowers should have a link: a real directory or file that carries a
# bigpowers skill name in a host's own path, or any bigpowers entry in ~/.agents/skills, a discovery root no
# host in the manifest owns. User-owned entries (names that are not bigpowers skills) are never reported.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
pass=0; fail=0
ok()  { printf 'ok   %s\n' "$1"; pass=$((pass + 1)); }
bad() { printf 'FAIL %s\n' "$1"; fail=$((fail + 1)); }

SKILL="$(ls "$REPO_ROOT/skills" | grep -v '^\.' | head -1)"   # a real bigpowers skill name
[[ -n "$SKILL" ]] || { echo "skip: no skills/ to name"; exit 0; }

# A fixture HOME per case; never the real one.
new_home() { rm -rf "$WORK/home"; mkdir -p "$WORK/home"; }
verify() { HOME="$WORK/home" bash "$REPO_ROOT/scripts/verify-distribution.sh" --strict 2>&1; }
status_of() { local rc=0; "$@" >/dev/null 2>&1 || rc=$?; echo "$rc"; }

# T1 — a clean HOME is clean.
new_home
if out="$(verify)" && grep -q 'clean' <<<"$out"; then ok "T1 a clean HOME is clean"; else bad "T1 clean HOME: $(tr '\n' ' ' <<<"$out")"; fi

# T2 — a real copy of a bigpowers skill in ~/.claude/skills (a skill-links host that is not pi).
new_home; mkdir -p "$WORK/home/.claude/skills/$SKILL"; echo "---" > "$WORK/home/.claude/skills/$SKILL/SKILL.md"
rc=0; out="$(verify)" || rc=$?
if [[ $rc -eq 1 ]] && grep -q "\.claude/skills/$SKILL" <<<"$out"; then ok "T2 a copied skill in ~/.claude/skills is named, --strict exits 1"; else bad "T2 rc=$rc out: $(tr '\n' ' ' <<<"$out")"; fi

# T3 — user-owned entries and managed links are not leftovers.
new_home; mkdir -p "$WORK/home/.claude/skills/my-own-private-skill" "$WORK/bp/skills/$SKILL"
ln -s "$WORK/bp/skills/$SKILL" "$WORK/home/.claude/skills/$SKILL"
if out="$(verify)" && grep -q 'clean' <<<"$out"; then ok "T3 a user-owned directory and a managed link are not leftovers"; else bad "T3 false positive: $(tr '\n' ' ' <<<"$out")"; fi

# T4 — rule-links host (kilocode): a regular file named like a skill is a copy.
new_home; mkdir -p "$WORK/home/.kilocode/rules"; echo x > "$WORK/home/.kilocode/rules/$SKILL.md"
rc=0; out="$(verify)" || rc=$?
if [[ $rc -eq 1 ]] && grep -q "\.kilocode/rules/$SKILL" <<<"$out"; then ok "T4 a copied rule file in ~/.kilocode/rules is named"; else bad "T4 rc=$rc out: $(tr '\n' ' ' <<<"$out")"; fi

# T5 — dir-link host (antigravity): a real directory holding bigpowers skills is a copy; cursor's own
# rules directory with only the user's rules is not.
new_home; mkdir -p "$WORK/home/.gemini/config/plugins/bigpowers/skills/$SKILL"
rc=0; out="$(verify)" || rc=$?
if [[ $rc -eq 1 ]] && grep -q "\.gemini/config/plugins/bigpowers" <<<"$out"; then ok "T5 a real directory where antigravity links its plugin is named"; else bad "T5 rc=$rc out: $(tr '\n' ' ' <<<"$out")"; fi
new_home; mkdir -p "$WORK/home/.cursor/rules"; echo x > "$WORK/home/.cursor/rules/my-own-rule.mdc"
if out="$(verify)" && grep -q 'clean' <<<"$out"; then ok "T6 cursor's own rules directory with only user rules is not a leftover"; else bad "T6 false positive: $(tr '\n' ' ' <<<"$out")"; fi

# T7 — ~/.agents/skills is a discovery root no host owns: a bigpowers link or copy there is a leftover.
new_home; mkdir -p "$WORK/home/.agents/skills" "$WORK/checkouts/bigpowers/skills/$SKILL"
ln -s "$WORK/checkouts/bigpowers/skills/$SKILL" "$WORK/home/.agents/skills/$SKILL"
rc=0; out="$(verify)" || rc=$?
if [[ $rc -eq 1 ]] && grep -q "\.agents/skills" <<<"$out"; then ok "T7 a bigpowers entry in ~/.agents/skills is named"; else bad "T7 rc=$rc out: $(tr '\n' ' ' <<<"$out")"; fi

# T8 — `bigpowers setup --verify` exists and agrees with `install.sh --verify`, clean and dirty.
for state in clean dirty; do
  new_home
  [[ $state == dirty ]] && { mkdir -p "$WORK/home/.claude/skills/$SKILL"; echo "---" > "$WORK/home/.claude/skills/$SKILL/SKILL.md"; }
  setup_out="$(HOME="$WORK/home" node "$REPO_ROOT/bin/bigpowers.js" setup --verify 2>&1)" && setup_rc=0 || setup_rc=$?
  install_rc=$(HOME="$WORK/home" status_of bash "$REPO_ROOT/scripts/install.sh" --verify)
  if grep -q "Unknown option" <<<"$setup_out"; then bad "T8 ($state) setup --verify is an unknown option"
  elif [[ "$setup_rc" == "$install_rc" ]]; then ok "T8 ($state) setup --verify exits $setup_rc, as install.sh --verify does"
  else bad "T8 ($state) setup --verify exit $setup_rc, install.sh --verify exit $install_rc"; fi
done

# T9 — doctor reads the same check, so it reports the leftover too.
new_home; mkdir -p "$WORK/home/.claude/skills/$SKILL"; echo "---" > "$WORK/home/.claude/skills/$SKILL/SKILL.md"
doc_out="$(HOME="$WORK/home" node "$REPO_ROOT/bin/bigpowers.js" doctor 2>&1 || true)"
if grep -q "\.claude/skills/$SKILL" <<<"$doc_out"; then ok "T9 doctor names the leftover copy"; else bad "T9 doctor does not name it: $(tr '\n' ' ' <<<"$doc_out" | cut -c1-240)"; fi

printf '\n%s\n' "$( [ "$fail" -eq 0 ] && echo "PASS: $pass/$((pass + fail)) leftover-copy checks" || echo "FAIL: $fail of $((pass + fail)) checks" )"
[ "$fail" -eq 0 ] || exit 1
