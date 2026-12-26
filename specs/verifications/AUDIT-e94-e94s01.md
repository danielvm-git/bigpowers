# Audit Code: e94 / e94s01 (risk classifier)

audited_range: { base: 3b33d7365fbd1da1ec34cf4db685ecfaec7e3765, head: c008d6a383c5fba67449107e6ff9a17caade66c9, commits: 9 }

The last commit is the one that adds this file, the security review and the status update.
Generated adapters, the replay file and the website pages are renders and are not reviewed line by line.

**VERDICT: PASS** (3 items waived, stated below)

This is a self-review by the coding agent. No independent reviewer ran; `request-review` is the next step.

## What was executed

| Check | Command | Result |
|---|---|---|
| Story tests | `bash scripts/test-classify-pr-risk.sh` | 44 passed |
| Drift list | `bash scripts/test-classify-pr-risk.sh --drift-list` | 12 passed |
| Replay, 40 merged PRs | `bash scripts/classify-pr-risk.sh --replay 40 --out specs/verifications/risk-replay-2026-12-20.json` | 6 low, 3 medium, 31 high; 11 of 11 guard PRs high; 0 errors |
| Compliance | `npm run compliance` | exit 0 |
| Verification gates | `bash scripts/run-verification-gates.sh` | 77 of 77 after the g12 fix (76 of 77 before it) |
| Strict traceability | `bash scripts/trace-stories.sh --strict` | exit 0 |
| Plan consistency | `bash scripts/lib/plan-consistency-check.sh specs/epics/e94-merge-by-risk/` | pass |

Hand-run hostile inputs: `..`, `.`, `//`, trailing `/`, an absolute path, a name with a newline, a
name with glob characters, a name holding `$(...)`, a bad PR number, a bad range, no arguments.
All failed closed or stayed data; the `$(...)` name created no file.

## Supply Chain & Security

- PASS No new dependency: `js-yaml` is already a production dependency `[OK]`.
- PASS No secret in the branch diff (the `sk-` pattern only matches the file name `risk-classifier.md`); no AI attribution footer; every subject is a Conventional Commit.
- PASS `gh` and `git` run through `execFileSync` with argument arrays; no shell, no `eval`.
- PASS Fail closed on an empty list, the file cap, an unclean path, a policy whose default is not high, and any error.
- PASS Security review: `specs/security/REVIEW.md`; threat model `specs/security/epics/e94/THREAT_MODEL.md`.

## Scope and style

- PASS Scope: classifier, policy, test, ADR, replay. No merge, hook or doctrine change (e94s02 to s05).
- PASS Functions are 20 lines or fewer after the refactor; the Node core is 201 lines, the test 150.
- PASS No dead code, no commented-out code, no `any` or lint suppressions.
- PASS Tests: the failing test was committed first (36 failures), the implementation second.
- PASS F.I.R.S.T: fast (no network in the unit tests), independent (a temp repo per run), repeatable, self-validating, timely.

## Found while building (fixed here)

- **g12 gate red.** `epic.yaml` said scoped/todo while `execution-status.yaml` said in_progress. Fixed in a separate commit.
- **Stale generated page.** `align-grid.mdx` still described the Python script after PR #248. Regenerated in a separate commit.
- **The drift gate does not cover everything it seems to.** `sync-skills.sh` does not regenerate the Gemini extension hooks, `README.md` or `website/src/content/docs`, so a hand edit there passes CI. The policy therefore does not ignore them (ADR-0008). Worth its own bug if the owner wants the gate widened.

## Waived items

1. `--pr` and `--replay` call `gh`, so the unit tests do not cover them. The replay ran for real on 40 PRs with 0 errors, and e94s02's shim will serve `gh api` so the classifier runs end to end.
2. The classifier trusts that `specs/risk-paths.yaml` names real paths; a typo in a glob is not detected. A rule that matches nothing is harmless (the path falls to the default or another rule), so no check was added.
3. 31 of 40 recent PRs are high, so the agent would merge 22%. This is a measurement, recorded in ADR-0008; whether to loosen `medium` or the gates list is the owner's decision.

## CONVENTIONS.md compliance

- PASS Output is under `specs/`, scripts under `scripts/`, no `gh issue create`, no direct GitHub REST call.
- PASS Generated targets were produced by `sync-skills.sh`, never hand-edited.
- PASS Story tags `# story: e94s01` are in the script, the Node core, the test and the policy.

## Next

`request-review` for an independent read, then `release-branch` for the PR. Because this PR adds
`scripts/classify-pr-risk.sh`, `specs/risk-paths.yaml` and the Node core, which the policy marks
high, the human merges it.
