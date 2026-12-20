#!/usr/bin/env bash
# story: e89s05
# check-host-artifacts.sh <HOME> — assert the artifact shape each host documents, in an
# installed HOME: Claude Code (~/.claude/skills/<name>/SKILL.md), pi (~/.pi/agent/skills/...),
# Cursor (~/.cursor/rules/<name>.mdc), Gemini CLI / Antigravity (~/.gemini/config/plugins/bigpowers).
# Every source skill must be present and its frontmatter name must equal its directory, since
# hosts key on it. Read-only. Issue #213.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
H="${1:?usage: check-host-artifacts.sh <HOME>}"
problems=()
bad() { problems+=("$1"); }

fm_name() { awk 'NR==1&&$0!="---"{exit} NR>1&&$0=="---"{exit} /^name:/{sub(/^name:[ ]*/,""); gsub(/["\x27]/,""); print; exit}' "$1"; }

skills=()
for d in "$REPO_ROOT"/skills/*/; do [[ -f "$d/SKILL.md" ]] && skills+=("$(basename "$d")"); done

skill_tree() { # <label> <dir>
  local label="$1" dir="$2" s
  [[ -d "$dir" ]] || { bad "$label: $dir missing"; return; }
  for s in "${skills[@]}"; do
    if [[ ! -f "$dir/$s/SKILL.md" ]]; then bad "$label: skill $s missing"; continue; fi
    [[ "$(fm_name "$dir/$s/SKILL.md")" == "$s" ]] || bad "$label: skill $s name differs from its directory"
  done
}

skill_tree "claude" "$H/.claude/skills"
skill_tree "pi" "$H/.pi/agent/skills"

for s in "${skills[@]}"; do
  f="$H/.cursor/rules/$s.mdc"
  if [[ ! -f "$f" ]]; then bad "cursor: rule $s missing"
  elif ! head -1 "$f" | grep -q '^---$' || ! sed -n '2,/^---$/p' "$f" | grep -q '^description:'; then
    bad "cursor: rule $s has no frontmatter description"
  fi
done

plug="$H/.gemini/config/plugins/bigpowers"
pkgver=$(node -p "require('$REPO_ROOT/package.json').version")
if [[ ! -f "$plug/plugin.json" ]]; then bad "gemini/antigravity: plugin.json missing"
else
  got=$(node -e "const j=JSON.parse(require('fs').readFileSync('$plug/plugin.json','utf8'));console.log((j.name||'')+' '+(j.version||''))" 2>/dev/null) \
    || { bad "gemini/antigravity: plugin.json is not valid JSON"; got=""; }
  [[ -z "$got" || "$got" == "bigpowers $pkgver" ]] || bad "gemini/antigravity: plugin.json is '$got', expected 'bigpowers $pkgver' (version drift)"
fi
skill_tree "gemini/antigravity" "$plug/skills"

if [[ ${#problems[@]} -gt 0 ]]; then
  echo "check-host-artifacts: ${#problems[@]} problem(s)" >&2
  printf '  %s\n' "${problems[@]}" | head -20 >&2
  exit 1
fi
echo "check-host-artifacts: OK (${#skills[@]} skills x 4 host shapes)"
