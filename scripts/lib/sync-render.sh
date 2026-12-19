#!/usr/bin/env bash
# story: e13s03 e39s04
# Render helpers for sync-skills.sh — build_body + per-target render_* functions.
# Source after skill-common.sh; expects CURSOR_RULES, GEMINI_*, PI_*, OKF_WIKI_* globals.

if [ -n "${SYNC_RENDER_LOADED:-}" ]; then
  return 0
fi
SYNC_RENDER_LOADED=1

build_body() {
  local skill_md="$1"
  local skill_dir="$2"
  local body extra_md

  body=$(awk '/^---/{f++; next} f>=2{print}' "$skill_md")
  for extra_md in $(find "$skill_dir" -maxdepth 1 -name "*.md" ! -name "SKILL.md" | LC_ALL=C sort); do
    body="$body"$'\n\n'"---"$'\n\n'"$(cat "$extra_md")"
  done
  echo "$body" | grep -v 'disable-model-invocation'
}

render_cursor() {
  local cursor_file="$CURSOR_RULES/$IR_NAME.mdc"
  {
    echo "---"
    echo "description: \"$IR_DESC_ESCAPED\""
    echo "alwaysApply: false"
    echo "---"
    echo ""
    echo "$IR_BODY"
  } > "$cursor_file"
}

render_gemini_skill() {
  mkdir -p "$GEMINI_SKILLS/$IR_NAME"
  {
    echo "---"
    echo "name: $IR_NAME"
    echo "description: \"$IR_DESC_ESCAPED\""
    echo "---"
    echo ""
    echo "$IR_BODY"
  } > "$GEMINI_SKILLS/$IR_NAME/SKILL.md"
}

render_gemini_command() {
  mkdir -p "$GEMINI_COMMANDS/prompts"
  local prompt_file="commands/prompts/$IR_NAME.md"
  echo "$IR_BODY" > "$GEMINI_EXT_DIR/$prompt_file"
  {
    echo "description = \"$IR_DESC_ESCAPED\""
    echo "prompt = \"@{$prompt_file}\""
  } > "$GEMINI_COMMANDS/$IR_NAME.toml"
}

render_pi_skill() {
  mkdir -p "$PI_SKILLS/$IR_NAME"
  {
    echo "---"
    echo "name: $IR_NAME"
    echo "description: \"$IR_DESC_ESCAPED\""
    [[ -n "$IR_MODEL" ]] && echo "model: $IR_MODEL"
    # FORK-003: carry the Pi-native flag through the render pipeline so hidden
    # skills stay out of <available_skills> in the shipped .pi/skills copy.
    [[ "${IR_DISABLE_MODEL_INVOCATION:-}" == "true" ]] && echo "disable-model-invocation: true"
    echo "---"
    echo ""
    echo "$IR_BODY"
  } > "$PI_SKILLS/$IR_NAME/SKILL.md"
}

render_pi_prompt() {
  {
    echo "---"
    echo "description: $IR_DESCRIPTION"
    echo "---"
    echo ""
    echo "$IR_BODY"
  } > "$PI_PROMPTS/$IR_NAME.md"
}
