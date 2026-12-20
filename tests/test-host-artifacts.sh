#!/usr/bin/env bash
# story: e89s05
# Installed-artifact conformance: after a real install into a scratch HOME, every host finds the
# shape it documents (Claude Code, pi, Cursor, Gemini CLI, Antigravity), and the check fails
# when each shape is broken. Issue #213.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CHECK="$REPO_ROOT/scripts/check-host-artifacts.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
pass=0; fail=0
ok()  { printf 'ok   %s\n' "$1"; pass=$((pass + 1)); }
bad() { printf 'FAIL %s\n' "$1"; fail=$((fail + 1)); }

mkdir "$WORK/cwd"
(cd "$WORK/cwd" && HOME="$WORK/home" bash "$REPO_ROOT/scripts/install.sh" >/dev/null 2>&1)

# T1 — a fresh install conforms.
if out=$(bash "$CHECK" "$WORK/home" 2>&1); then ok "T1 fresh install conforms"; else bad "T1 fresh install fails: $(echo "$out" | tail -4)"; fi

# expect_fail <label> <needle> — the check must fail and name the defect.
expect_fail() {
  local label="$1" needle="$2" out
  if out=$(bash "$CHECK" "$WORK/home" 2>&1); then bad "$label passed"
  elif grep -qi "$needle" <<<"$out"; then ok "$label"; else bad "$label failed for the wrong reason: $(echo "$out" | tail -3)"; fi
}

# T2 — Claude Code: a dropped skill is caught.
rm "$WORK/home/.claude/skills/audit-code"
expect_fail "T2 Claude Code missing skill" "claude.*audit-code"
ln -s "$REPO_ROOT/skills/audit-code" "$WORK/home/.claude/skills/audit-code"

# T3 — Cursor: a dropped rule is caught. ~/.cursor/rules is a symlink into the repo, so work on a
# copy: mutating through the link would delete a tracked file.
rules="$WORK/home/.cursor/rules"
cp -RL "$rules" "$WORK/rules-copy" && rm "$rules" && mv "$WORK/rules-copy" "$rules"
rm "$rules/audit-code.mdc"
expect_fail "T3 Cursor missing rule" "cursor.*audit-code"
cp "$REPO_ROOT/.cursor/rules/audit-code.mdc" "$rules/audit-code.mdc"

# T4 — Antigravity plugin: wrong version is caught (work on a copy, never the repo render).
plug="$WORK/home/.gemini/config/plugins/bigpowers"
cp -RL "$plug" "$WORK/plug-copy" && rm "$plug" && mv "$WORK/plug-copy" "$plug"
bash "$CHECK" "$WORK/home" >/dev/null 2>&1 && ok "T4a copied plugin still conforms" || bad "T4a copy breaks the check"
node -e "const f='$plug/plugin.json',j=require(f);j.version='0.0.0';require('fs').writeFileSync(f,JSON.stringify(j))"
expect_fail "T4 plugin version drift" "antigravity.*version"

# T4b — Gemini CLI extension: wrong version is caught, and it is a separate path from Antigravity.
gem="$WORK/home/.gemini/extensions/bigpowers"
cp -RL "$gem" "$WORK/gem-copy" && rm "$gem" && mv "$WORK/gem-copy" "$gem"
node -e "const f='$gem/gemini-extension.json',j=require(f);j.version='0.0.0';require('fs').writeFileSync(f,JSON.stringify(j))"
expect_fail "T4b gemini extension version drift" "gemini.*version"
node -e "const f='$gem/gemini-extension.json',j=require(f);j.version=require('$REPO_ROOT/package.json').version;require('fs').writeFileSync(f,JSON.stringify(j))"

# T5 — frontmatter: a skill whose name differs from its directory is caught (pi + Claude Code both key on it).
node -e "const f='$plug/plugin.json',j=require(f);j.version=require('$REPO_ROOT/package.json').version;require('fs').writeFileSync(f,JSON.stringify(j))"
rm -rf "$WORK/home/.pi/agent/skills/audit-code"; mkdir "$WORK/home/.pi/agent/skills/audit-code"
printf -- '---\nname: other-name\ndescription: x\n---\n' > "$WORK/home/.pi/agent/skills/audit-code/SKILL.md"
expect_fail "T5 pi skill name != directory" "name"

echo "$pass passed, $fail failed"; [[ $fail -eq 0 ]]
