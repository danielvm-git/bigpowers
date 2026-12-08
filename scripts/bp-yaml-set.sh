#!/usr/bin/env bash
# story: BUG-2026-12-08-tier1-scripts-need-python
# bp-yaml-set.sh — patch a dotted key in a specs YAML file
# Usage: bp-yaml-set.sh <file> <dotted.key> <value>
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/skill-common.sh"
resolve_repo_root
FILE="${1:?file}"
KEY="${2:?dotted.key}"
VAL="${3:?value}"
node "$REPO_ROOT/scripts/lib/bp-yaml.js" set "$FILE" "$KEY" "$VAL"
