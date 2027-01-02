#!/usr/bin/env bash
# story: e37s13
# story: e100s01
# vibe.sh — Mistral Vibe target. Skills render as Vibe-native SKILL.md:
# frontmatter name + description only (the Vibe skill schema has no model
# field; Vibe ignores unknown keys, bigpowers renders clean). Context wires
# the AGENTS.md symlink.

render_skill() {
  # shellcheck source=../lib/adapter-guard.sh
  source "$(dirname "${BASH_SOURCE[0]}")/../lib/adapter-guard.sh"
  bp_assert_safe_skill_name "${IR_NAME-}" vibe >/dev/null || return 1
  local out="${VIBE_SKILLS:-.vibe/skills}/$IR_NAME"
  mkdir -p "$out"
  {
    echo "---"
    echo "name: $IR_NAME"
    echo "description: \"$IR_DESC_ESCAPED\""
    echo "---"
    echo ""
    echo "${IR_BODY_SKILL:-$IR_BODY}"
  } > "$out/SKILL.md"
}

wire_context() {
  source "$(dirname "${BASH_SOURCE[0]}")/../lib/context-wire.sh"
  wire_context_mode symlink "${1:-AGENTS.md}"
}

# If stdin is a pipe/redirect, read the SkillIR JSON and render.
# adapter-render-all.sh sources this file with stdin at /dev/null and calls
# render_skill in a loop; its grep for '[[ ! -t 0 ]]' is what opts this
# adapter into the bulk render path.
if [[ "${BASH_SOURCE[0]}" == "${0}" ]] && [[ ! -t 0 ]]; then
  JSON_INPUT=$(cat)
  if [[ -n "$JSON_INPUT" ]]; then
    IR_NAME=$(echo "$JSON_INPUT" | jq -r '.name')
    IR_MODEL=$(echo "$JSON_INPUT" | jq -r '.model // empty')
    IR_DESCRIPTION=$(echo "$JSON_INPUT" | jq -r '.description')
    IR_BODY=$(echo "$JSON_INPUT" | jq -r '.body')
    IR_BODY_SKILL=$(echo "$JSON_INPUT" | jq -r '.body_vibe_skill // .body')
    IR_DESC_ESCAPED=$(echo "$IR_DESCRIPTION" | sed 's/\\/\\\\/g; s/"/\\"/g')
    render_skill
  fi
fi
