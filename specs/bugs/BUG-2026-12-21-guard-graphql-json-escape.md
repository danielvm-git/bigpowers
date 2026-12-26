---
bug_id: BUG-2026-12-21-guard-graphql-json-escape
status: fixed
severity: medium
scope: guard-git hook
title: "A JSON \\u escape hides a GraphQL merge mutation sent with gh api --input"
files_changed: "scripts/lib/git-argv.js, extensions/omp-hooks.ts, specs/verifications/fixtures/guard-git-normalize.yaml"
approach: "Decode JSON escapes of the command text before GRAPHQL_MERGE"
risk_level: medium
commit_message: "fix(hooks): decode JSON escapes before the GraphQL merge check"
---

# BUG-2026-12-21-guard-graphql-json-escape

## Problem

**Actual:** `echo '{"query":"mutation{\u006dergePullRequest(...)}"}' | gh api graphql --input -` is allowed; gh decodes the escape before sending.

**Expected:** `\uXXXX` escapes are decoded before the GraphQL merge check, as percent escapes are for REST paths.

**Source:** Reviewers A and B, should-fix / consider. Found by the blind reviewers in iteration 5 of the PR 275 review (`specs/verifications/REVIEW-e94-round5.md`). The review cap (5/5) was reached, so the owner decided to land PR 275 with this listed as a known limit of the hook (`docs/references/merge-by-risk.md`) and fix it as a follow-up. The branch ruleset with required status checks is the enforcement boundary.

**Security impact:** the hook is a best-effort barrier; this is a bypass of it (or, for a false positive, a block of safe work). The remote stays protected by the branch ruleset.

## Acceptance Criteria

- [x] Each reproduction above has a row in `specs/verifications/fixtures/guard-git-normalize.yaml` (or a test) that fails before the fix
- [x] The shell hook, the pi fallback hook and the TS guard agree on the new rows

## Fix

`\uXXXX` escapes are decoded before the merge mutation check, in the arguments of `gh api`, in the command text and in its tokens (so `$'\x5cu006d...'` is seen too).
