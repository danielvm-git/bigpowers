#!/usr/bin/env bash
# story: e86s01 BUG-2026-12-20-generated-path-guard-absolute
# Test suite for generated-path edit blocking in pre-tool-use.sh.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
HOOK="$REPO_ROOT/hooks/pre-tool-use.sh"

pass_count=0
fail_count=0

assert_denied() {
  local label="$1"
  local input="$2"
  local output exit_code=0
  output=$(echo "$input" | bash "$HOOK" 2>&1) || exit_code=$?
  if [ "$exit_code" -ne 0 ] || echo "$output" | grep -q '"decision"[[:space:]]*:[[:space:]]*"deny"'; then
    echo "  PASS $label"
    pass_count=$((pass_count + 1))
  else
    echo "  FAIL $label (expected deny, got allow: $output)"
    fail_count=$((fail_count + 1))
  fi
}

assert_allowed() {
  local label="$1"
  local input="$2"
  local output exit_code=0
  output=$(echo "$input" | bash "$HOOK" 2>&1) || exit_code=$?
  if [ "$exit_code" -eq 0 ] && ! echo "$output" | grep -q '"decision"[[:space:]]*:[[:space:]]*"deny"'; then
    echo "  PASS $label"
    pass_count=$((pass_count + 1))
  else
    echo "  FAIL $label (expected allow, got deny: $output)"
    fail_count=$((fail_count + 1))
  fi
}

echo "=== Generated Path Hook Tests (e86s01) ==="

assert_denied "Deny direct edit to .cursor/rules" \
  '{"tool": "Edit", "file_path": ".cursor/rules/skill.mdc"}'

assert_denied "Deny direct edit to .gemini/extensions" \
  '{"tool": "Write", "file_path": ".gemini/extensions/bigpowers/skills/skill.md"}'

assert_allowed "Allow edit to source skills/ directory" \
  '{"tool": "Edit", "file_path": "skills/plan-work/SKILL.md"}'

# Claude Code sends absolute paths (BUG-2026-12-20-generated-path-guard-absolute).
edit_payload() { jq -nc --arg p "$1" --arg c "${2:-}" '{tool_name: "Edit", cwd: $c, tool_input: {file_path: $p}}'; }

for generated in .cursor/rules/x.mdc .gemini/extensions/bigpowers/x.md .windsurf/rules/x.md \
  .pi/prompts/x.md website/src/content/docs/skills/x.md; do
  assert_denied "Deny relative $generated" "$(edit_payload "$generated")"
  assert_denied "Deny absolute $generated" "$(edit_payload "$REPO_ROOT/$generated")"
done
assert_denied "Deny a new file in a folder that does not exist yet" \
  "$(edit_payload "$REPO_ROOT/.cursor/rules/new-dir/deep/x.mdc")"
assert_allowed "Allow absolute path to a source skill" \
  "$(edit_payload "$REPO_ROOT/skills/plan-work/SKILL.md")"

TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT
mkdir -p "$TMP_DIR/.cursor/rules"
cd "$TMP_DIR"

assert_denied "Deny a path relative to the session cwd, not the hook's" \
  "$(edit_payload .cursor/rules/x.mdc "$REPO_ROOT")"
# Nothing generates these folders in a consumer project: they are hand-written.
assert_allowed "Allow a consumer project's own absolute .cursor/rules" \
  "$(edit_payload "$TMP_DIR/.cursor/rules/mine.mdc")"
assert_allowed "Allow a consumer project's own relative .cursor/rules" \
  "$(edit_payload .cursor/rules/mine.mdc "$TMP_DIR")"

echo ""
echo "=== Summary: $pass_count passed, $fail_count failed ==="
if [ "$fail_count" -gt 0 ]; then
  exit 1
fi
exit 0
