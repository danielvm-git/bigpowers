---
bug_id: BUG-2026-12-21-omp-guard-handler-throws
status: fixed
severity: medium
scope: guard-git hook
title: "The TS tool_call handler does not catch an engine error"
files_changed: "extensions/omp-hooks.ts, scripts/omp-smoke.ts, scripts/validate-omp-extension.sh"
approach: "Wrap evaluateBashCall in the tool_call handler in try/catch returning block"
risk_level: medium
commit_message: "fix(hooks): block when the TS guard engine throws"
---

# BUG-2026-12-21-omp-guard-handler-throws

## Problem

**Actual:** A command with about 20,000 nested `"$(...)"` makes the tokenizer throw RangeError. The shell hooks turn that into "no verdict" and block; the TS handler throws to its host, which may treat it as allow.

**Expected:** The handler catches any engine error and blocks.

**Source:** Reviewer A, should-fix. Found by the blind reviewers in iteration 5 of the PR 275 review (`specs/verifications/REVIEW-e94-round5.md`). The review cap (5/5) was reached, so the owner decided to land PR 275 with this listed as a known limit of the hook (`docs/references/merge-by-risk.md`) and fix it as a follow-up. The branch ruleset with required status checks is the enforcement boundary.

**Security impact:** the hook is a best-effort barrier; this is a bypass of it (or, for a false positive, a block of safe work). The remote stays protected by the branch ruleset.

## Acceptance Criteria

- [x] Each reproduction above has a row in `specs/verifications/fixtures/guard-git-normalize.yaml` (or a test) that fails before the fix
- [x] The shell hook, the pi fallback hook and the TS guard agree on the new rows

## Fix

The tool_call handler catches any error and blocks. Nesting over 64 levels and an exhausted work budget are blocked by the engine itself, so the 20,000-level command no longer reaches a RangeError.
