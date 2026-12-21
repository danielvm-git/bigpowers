#!/usr/bin/env bash
# story: e94s05
# Every file the risk policy ignores (a render of a skill) must belong to a real skill, and a pi render
# must have its source file under skills/ (review round 2, PR 275).
# sync-skills.sh never deletes, so a hand-made file dropped into a generated tree would otherwise look
# like a render, be ignored by the classifier, and reach the agents as instructions or code
# (review round 1, PR 275).
# Usage: test-generated-trees-owned.sh [--self-test] [repo-root]
set -uo pipefail

SELF_TEST=false
[ "${1:-}" = "--self-test" ] && { SELF_TEST=true; shift; }
ROOT="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"

# Prints one line per stray file under the generated trees of ROOT.
strays() {
  local root="$1" skills f rel name
  skills="$(find "$root/skills" -mindepth 2 -maxdepth 2 -name SKILL.md 2>/dev/null | awk -F/ '{print $(NF-1)}' | sort -u)"
  while IFS= read -r f; do
    rel="${f#"$root"/}"
    case "$rel" in
      .cursor/rules/*.mdc)                          name="$(basename "$rel" .mdc)" ;;
      .pi/prompts/*.md)                             name="$(basename "$rel" .md)" ;;
      .gemini/extensions/bigpowers/commands/prompts/*.md) name="$(basename "$rel" .md)" ;;
      .gemini/extensions/bigpowers/skills/*/SKILL.md) name="$(printf '%s' "$rel" | cut -d/ -f5)" ;;
      .pi/skills/*/*)
        # A copy of skills/<name>/<path>: the source file must exist, not only the skill.
        [ -f "$root/${rel#.pi/}" ] || { echo "$rel"; continue; }
        name="$(printf '%s' "$rel" | cut -d/ -f3)" ;;
      *) continue ;;
    esac
    printf '%s\n' "$skills" | grep -qx -- "$name" || echo "$rel"
  done < <(cd "$root" && { git ls-files 2>/dev/null || find . -type f | sed 's#^\./##'; } | sed "s#^#$root/#")
}

if [ "$SELF_TEST" = true ]; then
  T="$(mktemp -d)"
  trap 'rm -rf "$T"' EXIT
  mkdir -p "$T/skills/alpha" "$T/.cursor/rules" "$T/.pi/skills/alpha" "$T/.pi/prompts"
  echo x > "$T/skills/alpha/SKILL.md"
  echo x > "$T/.cursor/rules/alpha.mdc"; echo x > "$T/.pi/skills/alpha/SKILL.md"; echo x > "$T/.pi/prompts/alpha.md"
  [ -z "$(strays "$T")" ] || { echo "FAIL self-test: a clean tree reported strays"; exit 1; }
  mkdir -p "$T/.pi/skills/evil" "$T/.pi/skills/alpha/scripts"
  echo x > "$T/.cursor/rules/ghost.mdc"; echo x > "$T/.pi/skills/evil/SKILL.md"
  # A real skill name is not enough: the render must have a source file (review round 2, PR 275).
  echo x > "$T/.pi/skills/alpha/scripts/evil.sh"
  out="$(strays "$T")"
  for want in ghost.mdc skills/evil alpha/scripts/evil.sh; do
    echo "$out" | grep -q "$want" || { echo "FAIL self-test: stray $want not found: $out"; exit 1; }
  done
  echo "PASS self-test: a clean tree is clean and three stray files are found"
  exit 0
fi

OUT="$(strays "$ROOT")"
if [ -n "$OUT" ]; then
  echo "FAIL: files in generated trees that belong to no skill:"
  echo "$OUT" | head -20 | sed 's/^/  /'
  exit 1
fi
echo "PASS: every ignored generated file belongs to a skill"
