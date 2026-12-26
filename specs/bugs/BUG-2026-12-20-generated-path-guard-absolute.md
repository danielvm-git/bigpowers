---
bug_id: BUG-2026-12-20-generated-path-guard-absolute
status: resolved
severity: medium
scope: hooks
title: The generated-path guard allows every edit sent with an absolute path
---

# BUG-2026-12-20-generated-path-guard-absolute

## Problem

**Actual:** the pre-tool-use hook blocks an edit to a generated file only when the payload carries a path relative to the repo root. Claude Code sends absolute paths, so the P0 rule `[no-generated-edits]` never fired there. Two generated trees (`.pi/`, `website/src/content/docs/`) were not covered in any form, although e86s01 task 1 lists them and is marked done.

**Expected:** an edit to any generated tree is denied, whether the path is relative or absolute.

**Reproduce:** pipe `{"tool_name":"Edit","tool_input":{"file_path":"<repo>/.cursor/rules/x.mdc"}}` to the hook. It exits 0.

**History:** novel. Same family as BUG-2026-11-03-guard-git-flag-normalize: a rule that matches the literal text of its input instead of its meaning.

**Security impact:** NONE. No security exploit path identified; CI still diffs the generated trees.

## Root Cause Analysis

- **Reproduce:** confirmed, relative path exits 2 and absolute path exits 0 for the same file.
- **Isolate:** the rule anchors each pattern to the start of the raw string, so a leading directory defeats it.
- **Hypothesize:** resolving the path against its repo root before matching closes the gap.
- **Verify:** the new absolute-path cases fail before the change and pass after it.

Contributing factors:

- The test suite sent relative paths only, a shape Claude Code does not produce.
- The documented Claude Code matcher was `Bash`, so a project that followed the reference never ran the hook on Edit or Write.
- The relative rule also ignored which project it ran in. A match on absolute paths alone would block hand-written `.cursor/rules/` in consumer projects, where nothing generates them.

Risk level: Low.

## TDD Fix Plan

1. **RED**: absolute paths to each generated tree, existing or new, are denied
   **GREEN**: resolve the path to its bigpowers checkout, then match the part below the root
   **verify**: `bash scripts/test-generated-path-hook.sh`
2. **RED**: the same folder names in a project without the generator are allowed
   **GREEN**: treat a path as generated only when its checkout holds `scripts/sync-skills.sh`
   **verify**: `bash scripts/test-generated-path-hook.sh`

## Acceptance Criteria

- [x] Absolute and relative paths get the same verdict
- [x] All five generated trees are covered
- [x] Consumer projects can edit their own `.cursor/rules/`
- [x] The documented Claude Code matcher includes Edit and Write
- [x] Existing hook tests still pass

## Resolution

**Fixed:** 2026-12-20
**Root cause confirmed:** the rule matched the raw path string, so an absolute path never matched.
**Fix applied:** the hook resolves the path to its bigpowers checkout, then matches the part below the root. It covers all five generated trees. The documented Claude Code matcher is now `Bash|Edit|Write`.
**Hardening added:** 15 regression cases (absolute, relative, missing folder, other session cwd, consumer project) in the golden gate that already runs this suite.
**Generalize sweep:** one other rule reads the raw path, the test lock. It matches at any depth, so absolute paths work. Known limit, not changed here: it also matches a parent folder named `test/` above the repo.
**Not covered:** the OMP extension has no file-edit rule at all.
**Evidence:** `bash scripts/test-generated-path-hook.sh` (18 passed)
**Commit:** `fix(hooks): block generated files sent as absolute paths`
