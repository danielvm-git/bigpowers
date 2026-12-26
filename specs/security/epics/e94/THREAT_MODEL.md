# Threat Model — Epic e94: Merge by risk

**Date:** 2026-12-20
**Risk Level:** MEDIUM — the epic builds a control that decides who may merge, so a flaw widens what an agent can merge.
**Epic Scope:** `scripts/classify-pr-risk.sh` and its Node core, `specs/risk-paths.yaml`, `scripts/merge-pr.sh`, the merge rules in `hooks/pre-tool-use.sh` and `extensions/omp-hooks.ts`, `scripts/land-branch.sh`, and the doctrine that names them.

## Surface Area

| Component | Type | Exposure |
|-----------|------|----------|
| `specs/risk-paths.yaml` | Policy file | Defines every tier; a loose rule or a rule order change widens agent merges |
| `classify-pr-risk` | Node + bash | Reads file names from git or `gh`; file names are attacker-controlled text |
| `merge-pr.sh` | Bash | Runs `gh pr merge`; the only sanctioned merge path |
| Hook merge rule | Shell and TS | Must deny every other merge route an agent can type |
| `land-branch.sh` | Bash | Solo-local integrate to `main` |

## Vulnerability Assessment

### 1. Fail-open classification

**Category:** Security misconfiguration
**Severity:** HIGH if it happened
**Risk:** An error, an empty list or an unknown path read as low would let the agent merge unreviewed code.
**Mitigation:** `default: high`; any read, parse or API error prints `high` with `classify_error`; an empty or possibly truncated file list is `high`; tests cover each case.

### 2. Rename out of a protected path

**Category:** Control bypass
**Severity:** MEDIUM
**Risk:** Moving `hooks/x.sh` to `docs/x.md` shows only the new path and hides the removal from a guarded path.
**Mitigation:** Both old and new paths are classified (`previous_filename` from the API, `--no-renames` locally).

### 3. Hostile file names

**Category:** Injection
**Severity:** MEDIUM
**Risk:** A name with a newline, `..`, a leading `/` or shell metacharacters could split a list or reach a shell.
**Mitigation:** Names stay data: no shell, no `eval`; `gh` and `git` run through `execFile` with an argument array; the file list is read as JSON lines or NUL-separated; a name that is not a clean relative path is `high`.

### 4. Policy edited in the same PR it judges

**Category:** Privilege escalation
**Severity:** MEDIUM
**Risk:** A PR that loosens `risk-paths.yaml` and a guarded file could classify itself as low.
**Mitigation:** `specs/risk-paths.yaml` and the classifier are themselves `high`; the classifier reads the policy from the base branch in PR mode when it can, and the replay flags any policy change.

### 5. Verify commands in epic files

**Category:** Command execution
**Severity:** LOW (accepted)
**Risk:** `specs/epics/**` hold `verify:` commands that `run-story-verify.sh` executes. A PR can change them and still be classified below high.
**Mitigation:** Accepted: they run only in the owner's checkout and CI, which is the same trust boundary as the rest of the repository, and every planning PR would otherwise need a human. CI gates and `run-story-verify.sh` stay the control.

### 6. Time of check, time of use

**Category:** Race
**Severity:** MEDIUM
**Risk:** A commit pushed after the checks pass would merge unchecked.
**Mitigation:** e94s03 pins the merge to the verified head with `--match-head-commit`.

### 7. Other merge routes

**Category:** Control bypass
**Severity:** MEDIUM
**Risk:** `gh pr merge --admin`, `--auto`, the merge API, or a wrapper such as `bash -c` skip the script.
**Mitigation:** e94s04 denies them in both hooks on parsed argv. Residual: a human-approved shell, another host without the hook, or a tool that is not Bash. The hook is a barrier, not a boundary; the ruleset on `main` is the boundary and stays the owner's setting.

## Residual risk

| Item | Severity | Status |
|---|---|---|
| Epic `verify:` commands below high | Low | accepted |
| Hosts without the hook | Medium | documented; ruleset recommended |

No new dependency, network service or credential is introduced; `gh` uses the user's existing login.
