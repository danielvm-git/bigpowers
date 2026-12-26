#!/usr/bin/env bash
# story: e50s03
# doctor.sh — self-diagnose host integration defects (install channels, skill links,
# SKILL.md frontmatter, MCP key placement). Usage: bash scripts/doctor.sh [--json]
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
exec node "$REPO_ROOT/scripts/lib/doctor.js" "$REPO_ROOT" "$@"
