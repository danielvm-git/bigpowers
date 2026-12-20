# Security Review: epic e94, story e94s04 (merge guard)

Branch `danielvm-git/plan-merge-by-risk` vs `main`. Reviewed `3b33d736..1550d295`,
excluding generated adapter copies, wiki pages and the replay file.

**Verdict: no HIGH findings. No new dependency, network service, credential or deserialization surface.**

Threat model: `specs/security/epics/e94/THREAT_MODEL.md`.

## Checks performed

| Check | Result |
|---|---|
| Secrets in the branch diff | only false positives (the `sk-` pattern matches `risk-classifier.md`) |
| Guard bypass by command shape | a glued `;`, `&&`, `||`, `|`, `&`, a newline, `$(...)`, a backtick, a subshell, `bash -c`, `sh -c`, `eval`, an env prefix, a path to `gh`: all denied for git and gh rules (91 rows, shell and TS agree) |
| Over-blocking | quoted prose, `merge-pr.sh`, `gh pr view`, `gh pr checks`, `gh pr merge --help`, `--disable-auto`, API reads of a PR and a local `git merge` stay allowed |
| Land mode | `GIT_BIGPOWERS_LAND=1`, set in the environment or inline, does not unlock a PR merge (tested) |
| land-branch | a high, unknown or unclassifiable branch needs a terminal and the typed branch name; a confirmation piped to a script is refused; a branch that loosens its own policy is judged by the base policy (tested) |
| No node | the hooks block the literal `gh pr merge`; the classifier-less land case reads as high |
| Mutation run | 18 mutations, all killed |

## Residual risk

| Item | Severity | Status |
|---|---|---|
| A guard that reads command text cannot see `bash -c "$VAR"`, a GraphQL file, `gh alias` or a script that calls gh inside | Medium | documented; the ruleset on `main` is the boundary |
| 9 guards of other hosts (Cline, CodeBuddy, Codex, Hermes, Kilocode, Qwen, Trae and Windsurf, and the shared core that Cursor and Gemini use) still match substrings | Medium | tracked in the sweep file; a follow-up |
| The installed hook is the previous release until the next one is installed | Low | the doctrine story tells the owner to update |

BUG-2026-12-20-guard-argv-bypass-separators (High) is resolved in this story. No unresolved HIGH finding with confidence >= 8.
