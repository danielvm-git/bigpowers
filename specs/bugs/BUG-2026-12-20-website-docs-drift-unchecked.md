---
bug_id: BUG-2026-12-20-website-docs-drift-unchecked
status: open
severity: low
scope: ci / website
title: "CI's generated-artifact diff covers website/src/content/docs, but sync-skills never regenerates it, so stale website pages pass"
files_changed: "(none yet)"
approach: "Either run website/scripts/prebuild.mjs before the CI diff (and in sync-skills), or untrack website/src/content/ to match .gitignore and drop it from the diff list"
risk_level: low
commit_message: "fix(ci): make the website docs drift check real"
---

# BUG-2026-12-20-website-docs-drift-unchecked

## Problem

**Actual:** `.github/workflows/test-build-release.yml` runs `scripts/sync-skills.sh` and then `git diff --exit-code` over the generated trees, including `website/src/content/docs`. `sync-skills.sh` never writes that tree; only `website/scripts/prebuild.mjs` does. The check therefore always passes for website pages. The committed `skills/align-grid.mdx` page kept `grid_tokens.py` for 12 days after #248 ported the generator to `grid-tokens.js`.

**Expected:** a skill change that alters its website page fails CI until the page is regenerated, or the website pages are not committed at all.

**Reproduce:** `bash scripts/sync-skills.sh && git status website/` shows nothing; `node website/scripts/prebuild.mjs && git status website/` shows the stale page.

**Also:** `.gitignore` ignores `website/src/content/` (e33s05), yet 91 files under it are still tracked, so they are neither regenerated nor dropped.

**Security impact:** NONE.

## Acceptance Criteria

- [ ] A stale committed website page fails the CI generated-artifact check, or website pages are no longer tracked
