#!/usr/bin/env bash
# story: e33s02
# Docs site base-path guard — generated content must include /bigpowers prefix
# for GitHub Pages (see BUG-2026-09-13, #127).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WEBSITE="$REPO_ROOT/website"
SITE_BASE="/bigpowers"
ERRORS=0

source "$REPO_ROOT/scripts/lib/test-assertions.sh"

ensure_website_deps() {
  if [[ -d "$WEBSITE/node_modules/astro" ]]; then
    return 0
  fi
  if ! command -v npm >/dev/null 2>&1; then
    ta_err "npm unavailable and website/node_modules missing — cannot run build check"
    return 1
  fi
  echo "info: installing website deps (golden-suite only installs repo root npm ci)"
  if ! (cd "$WEBSITE" && npm ci >/dev/null 2>&1); then
    ta_err "website npm ci failed — cannot run build check"
    return 1
  fi
  ta_ok "website deps installed for build check"
}

# The pages are not committed, so write them before reading them.
if ! node "$WEBSITE/scripts/prebuild.mjs" >/dev/null; then
  ta_err "website prebuild failed — cannot check the generated pages"
fi

INDEX_MDX="$WEBSITE/src/content/docs/index.mdx"
LLMS_TXT="$WEBSITE/public/llms.txt"

echo "--- [docs] generated landing hero link ---"
if [[ ! -f "$INDEX_MDX" ]]; then
  ta_err "missing $INDEX_MDX — run cd website && npm run generate"
elif grep -q "link: ${SITE_BASE}/skills/" "$INDEX_MDX"; then
  ta_ok "hero Browse skills link includes SITE_BASE"
else
  ta_err "hero link missing ${SITE_BASE}/skills/ prefix in index.mdx"
fi

echo "--- [docs] no root-absolute skill links in landing page ---"
if [[ -f "$INDEX_MDX" ]] && grep -E '\]\(/skills/' "$INDEX_MDX" >/dev/null 2>&1; then
  ta_err "index.mdx still contains root-absolute /skills/ links"
else
  ta_ok "index.mdx skill links are base-prefixed or absent"
fi

echo "--- [docs] llms.txt URL shape ---"
if [[ ! -f "$LLMS_TXT" ]]; then
  ta_err "missing $LLMS_TXT — run cd website && npm run generate"
elif grep -q '/bigpowers/bigpowers/' "$LLMS_TXT"; then
  ta_err "llms.txt double-prefixes SITE_BASE in URLs"
else
  ta_ok "llms.txt has no /bigpowers/bigpowers/ double prefix"
fi

echo "--- [docs] production build hero href ---"
if ! command -v npm >/dev/null 2>&1; then
  echo "warn: npm unavailable — skipping dist/index.html check"
elif ensure_website_deps; then
  BUILD_ERR=$(mktemp)
  if (cd "$WEBSITE" && npm run build >/dev/null 2>"$BUILD_ERR"); then
    if grep -q 'href="/bigpowers/skills/"' "$WEBSITE/dist/index.html" 2>/dev/null; then
      ta_ok "dist/index.html hero href includes /bigpowers/skills/"
    else
      ta_err "dist/index.html missing href=\"/bigpowers/skills/\" for Browse skills"
    fi
  else
    ta_err "website build failed — $(head -3 "$BUILD_ERR" 2>/dev/null | tr '\n' ' ')"
  fi
  rm -f "$BUILD_ERR"
fi

echo "---"
if [[ "$ERRORS" -eq 0 ]]; then
  echo "Docs base-path validation passed"
else
  echo "Docs base-path validation FAILED ($ERRORS error(s))"
  exit 1
fi
