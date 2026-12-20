# Security Review: epic e94, story e94s03 (CI lock)

Branch `danielvm-git/plan-merge-by-risk` vs `main`. Reviewed `3b33d736..349ac907`,
excluding generated adapter copies, wiki pages and the replay file.

**Verdict: no HIGH findings. No new dependency, network service, credential or deserialization surface.**

Threat model: `specs/security/epics/e94/THREAT_MODEL.md`. Earlier stories: `specs/verifications/AUDIT-e94-e94s01.md` and `AUDIT-e94-e94s02.md`.

## Checks performed

| Check | Result |
|---|---|
| Secrets in the branch diff | only false positives (the `sk-` pattern matches `risk-classifier.md`) |
| Time of check, time of use | the head is re-read just before the merge; a mismatch is exit 5; the merge is pinned with `--match-head-commit`; a rejected merge is not retried (tested) |
| Fail open | no checks, only skipped checks, an unknown bucket, a failed or cancelled check, a cancelled or timed-out workflow run: none merges or reports green (tested; 9 mutations killed) |
| Input handling | `--timeout` and `--interval` must be whole numbers; nothing from `gh` reaches a shell |
| Denial of service | the wait is bounded by `--timeout`; the poll interval has a floor of 1 s |

## Residual risk

| Item | Severity | Status |
|---|---|---|
| An agent can still run `gh pr merge` directly | Medium | e94s04 adds the hook rule; the ruleset on `main` stays the boundary |
| The wait is long inside one command | Low | the doctrine story says to run it in the background |

BUG-2026-12-20-wait-for-ci-fail-open (High) is resolved in this story. No unresolved HIGH finding with confidence >= 8.
