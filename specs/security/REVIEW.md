# Security Review: epic e94, story e94s05 (doctrine and golden gates)

Branch `danielvm-git/plan-merge-by-risk` vs `main`. Reviewed `dfccc8a1..4de8a975`,
excluding generated adapter copies, wiki pages and the replay file.

**Verdict: no HIGH findings. No new dependency, network service, credential or deserialization surface.**

Threat model: `specs/security/epics/e94/THREAT_MODEL.md`. Earlier stories: `specs/verifications/AUDIT-e94-e94s01.md` to `AUDIT-e94-e94s04.md`.

## Checks performed

| Check | Result |
|---|---|
| Secrets in the branch diff | only false positives (the `sk-` pattern matches `risk-classifier.md`) |
| Doctrine weakens a control | no: it removes the raw `gh pr merge` from `release-branch` and CONVENTIONS and says the hook denies it |
| Agent instructions | exit 3 tells the agent to stop and report; the doctrine forbids looking for another way |
| Gate list | three gates added; none removed or relaxed; the existing parity gate is kept |
| Packaging | the new reference page is on the `.npmignore` allow list, so a shipped skill never links to a file the package omits (`package-contents` passes) |
| Owner-only setting | the ruleset change is named as the owner's step; nothing here changes it |

## Residual risk

| Item | Severity | Status |
|---|---|---|
| The agent path is a barrier; another host or a shell can still merge | Medium | the ruleset on `main` is the boundary, the owner's setting |
| 9 guards of other hosts still match substrings | Medium | tracked in the sweep file; a follow-up |
| The installed hook is the previous release until the next one is installed | Low | the reference page and the handoff say to run `bigpowers update` |

No unresolved HIGH finding with confidence >= 8 in the epic.
