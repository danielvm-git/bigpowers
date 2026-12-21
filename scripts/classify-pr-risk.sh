#!/usr/bin/env bash
# story: e94s01
# classify-pr-risk.sh — merge tier (low | medium | high) from the files a change touches.
# Thin wrapper; the engine is scripts/lib/classify-pr-risk.js (Node + js-yaml).
#
# Usage:
#   classify-pr-risk.sh --files-from - [--null]     paths on stdin (newline, or NUL with --null)
#   classify-pr-risk.sh --range A..B                git diff between two refs (renames count twice)
#   classify-pr-risk.sh --pr N                      a GitHub PR, through gh (previous names included)
#   classify-pr-risk.sh --replay N [--out FILE]     classify the last N merged PRs
# Options: --config FILE  --policy-ref REF  --max-files N (default 3000)
#
# Output: JSON {tier, reasons[{file,rule,tier}], ignored[], truncated}.
# Exit: 0 a verdict, 1 an error (the JSON still says high), 2 bad usage.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/skill-common.sh"
resolve_repo_root
exec node "$REPO_ROOT/scripts/lib/classify-pr-risk.js" --repo-root "$REPO_ROOT" "$@"
