# Security Review: epic e94, story e94s02 (merge-pr.sh)

Branch `danielvm-git/plan-merge-by-risk` vs `main`. Reviewed `3b33d736..ea7890b6`,
excluding generated adapter copies, wiki pages and the replay file.

**Verdict: no HIGH findings. No new dependency, network service, credential or deserialization surface.**

Full threat model: `specs/security/epics/e94/THREAT_MODEL.md`. The e94s01 review is in `specs/verifications/AUDIT-e94-e94s01.md`.

## Checks performed

| Check | Result |
|---|---|
| Secrets in the branch diff | only false positives (the `sk-` pattern matches the file name `risk-classifier.md`) |
| Injection through the PR number, base branch or head commit | digits only; a strict pattern with no leading `-`; 40 hex characters; all passed to `gh` and `git` as arguments |
| Fail open | no policy on the base, no verdict, an unknown tier, a failed fetch, a closed or draft PR, an unreadable PR: none merges |
| Policy self-loosening | the policy is read from `origin/<base>` (tested with a loosened working tree) |
| Time of check, time of use | the merge is pinned to the verified head with `--match-head-commit`; the mismatch test is in e94s03 |
| Mutation run | 6 mutations killed (one only after a test was added); a 7th hit a redundant fallback, removed |

## Residual risk

| Item | Severity | Status |
|---|---|---|
| An agent can still run `gh pr merge` directly | Medium | e94s04 adds the hook rule; the ruleset on `main` stays the boundary |
| `wait-for-ci.sh` reports success for cancelled runs | High | BUG-2026-12-20-wait-for-ci-fail-open, fixed first in e94s03 |
| Checks state is read once, without waiting | Low | e94s03 |

No unresolved HIGH finding with confidence >= 8 in this story. The wait-for-ci defect is logged and scheduled.
