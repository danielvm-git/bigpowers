# Security Review: epic e94, story e94s01 (risk classifier)

Branch `danielvm-git/plan-merge-by-risk` vs `main`. Reviewed `3b33d736..c008d6a3`,
excluding generated adapter copies, the replay file and website pages.

**Verdict: no HIGH findings. No new dependency, network service, credential or deserialization surface.**

Full threat model: `specs/security/epics/e94/THREAT_MODEL.md`.

## Checks performed

| Check | Result |
|---|---|
| Secrets (`sk-`, `ghp_`, `AKIA`, `xoxb-`, PEM) in the branch diff | only false positives: the `sk-` pattern matches the file name `e94s01-risk-classifier.md` |
| Injection through file names | names stay data: `execFileSync` with arrays, JSON-lines or NUL input; `$(...)` in a name created no file |
| Path traversal | `..`, `.`, `//`, a trailing `/`, an absolute path and control characters give high |
| Fail open | empty list, file cap, bad default, missing or broken policy, bad PR number, bad range: all give high |
| Policy self-loosening | `--policy-ref` keeps the committed policy in charge (tested); the policy file is high |
| Rename out of a guarded path | both names are classified (tested through a real git rename) |

## Residual risk

| Item | Severity | Status |
|---|---|---|
| Hosts that do not run the hook can still merge | Medium | e94s04 adds the hook rule; the ruleset on `main` is the boundary and stays the owner's setting |
| `specs/epics/**` is below high although it holds `verify:` commands | Low | accepted in the threat model |
| The classifier is not yet wired to any merge | Info | e94s02 to s05 |

No unresolved HIGH finding with confidence >= 8.
