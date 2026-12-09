#!/usr/bin/env bash
# sync-bugs-registry.sh — rebuild specs/bugs/registry.yaml + OKF concept bundles
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/skill-common.sh"
resolve_repo_root
BUGS="$REPO_ROOT/specs/bugs"
mkdir -p "$BUGS"

node "$REPO_ROOT/scripts/lib/sync-bugs-registry.js" "$BUGS"
