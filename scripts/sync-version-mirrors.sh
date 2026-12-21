#!/usr/bin/env bash
# story: e38s08
# sync-version-mirrors.sh — bump version mirrors across all config files
# Called by: @semantic-release/exec prepareCmd during release
# Usage: bash scripts/sync-version-mirrors.sh <version>
#
# Runs AFTER @semantic-release/npm has bumped package.json (so derived
# artifacts like .gemini/ and .pi/ read the new version from there).
# The release commits nothing back to main (the ruleset requires green checks), so these
# edits live only in the CI workspace and reach users through the npm package
# (BUG-2026-12-21-release-commit-blocked-by-required-checks).

set -euo pipefail

VERSION="${1:?usage: sync-version-mirrors.sh <version>}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

echo "sync-version-mirrors.sh: bumping mirrors to $VERSION"

# ── 1. YAML mirror fields ──────────────────────────────────────────────
node "$REPO_ROOT/scripts/lib/bp-yaml.js" set \
  "$REPO_ROOT/specs/state.yaml" bigpowers_version "$VERSION"

node "$REPO_ROOT/scripts/lib/bp-yaml.js" set \
  "$REPO_ROOT/specs/release-plan.yaml" release.version "$VERSION"

# release.last_tag mirrors the tag semantic-release is about to create (e83s01)
node "$REPO_ROOT/scripts/lib/bp-yaml.js" set \
  "$REPO_ROOT/specs/state.yaml" release.last_tag "v$VERSION"

# ── 2. Regenerate derived artifacts (reads already-bumped package.json) ─
bash "$REPO_ROOT/scripts/sync-skills.sh"

echo "sync-version-mirrors.sh: done — all mirrors at $VERSION"
