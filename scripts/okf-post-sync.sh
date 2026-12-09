#!/usr/bin/env bash
# story: e39s04
# okf-post-sync.sh — Post-processing pipeline for OKF skills-wiki generation.
# Called by sync-skills.sh --okf after concept files are rendered.
# Steps: cross-references from skill-graph.json → index.md → validate-okf.sh
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/skill-common.sh"
resolve_repo_root

GRAPH_JSON="$REPO_ROOT/specs/skill-graph.json"
OKF_WIKI_SKILLS="$REPO_ROOT/specs/skills-wiki/skills"
OKF_WIKI_DIR="$REPO_ROOT/specs/skills-wiki"
OKF_INDEX="$OKF_WIKI_DIR/index.md"

# ── Step 1: Run build-skill-graph.sh for cross-references ──────────
echo ""
echo "--- OKF post-sync ---"
echo "Step 1: Cross-references from skill graph..."

if [[ -x "$REPO_ROOT/scripts/build-skill-graph.sh" ]]; then
  bash "$REPO_ROOT/scripts/build-skill-graph.sh" --json || {
    echo "  WARNING: build-skill-graph.sh --json failed; cross-references will be fallback" >&2
  }
else
  echo "  WARNING: build-skill-graph.sh not found" >&2
fi

# ── Step 2: Add cross-references from skill-graph.json ─────────────
echo "Step 2: Adding cross-references to OKF concepts..."

if [[ -f "$GRAPH_JSON" ]]; then
  node "$REPO_ROOT/scripts/okf-add-references.js" "$GRAPH_JSON" "$OKF_WIKI_SKILLS"
else
  echo "  Adding fallback references..."
  node "$REPO_ROOT/scripts/okf-add-references.js" --fallback "$OKF_WIKI_SKILLS" 2>/dev/null || true
fi

# ── Step 3: Generate index.md with progressive disclosure ──────────
echo "Step 3: Generating index.md..."

node "$REPO_ROOT/scripts/lib/okf-index.js" "$OKF_WIKI_SKILLS" "$OKF_INDEX"

# ── Step 4: Validate OKF conformance ───────────────────────────────
echo "Step 4: Validating OKF conformance..."

VALIDATE_SCRIPT="$REPO_ROOT/scripts/validate-okf.sh"
if [[ -x "$VALIDATE_SCRIPT" ]]; then
  if bash "$VALIDATE_SCRIPT" --dir "$OKF_WIKI_SKILLS" 2>&1; then
    echo "  OKF validation: PASSED"
  else
    OKF_EXIT=$?
    echo "  OKF validation: exit code $OKF_EXIT (non-zero — see output above)" >&2
  fi
else
  echo "  WARNING: validate-okf.sh not found; skipping validation" >&2
fi

OKF_COUNT=$(find "$OKF_WIKI_SKILLS" -name "*.md" 2>/dev/null | wc -l | tr -d ' ')
echo ""
echo "okf-post-sync: $OKF_COUNT OKF concepts generated"
echo "  → specs/skills-wiki/skills/ ($OKF_COUNT .md files)"
echo "  → specs/skills-wiki/index.md (progressive-disclosure index)"
