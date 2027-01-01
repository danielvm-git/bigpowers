---
name: release-branch
model: haiku
metadata: {bigpowers-effort: standard}
description: Make the merge/PR/keep/discard decision for a feature branch, verify coverage gates, create the PR with gh, and delete the branch. Use when a feature is done and ready to ship, or when user says "release", "merge", or "open a PR".
---



# Release Branch

> **HARD GATE** — Do NOT merge or release if tests fail or if coverage gates are not met. If the branch is red, return to `develop-tdd` to fix regressions or add missing tests before proceeding.

Finalize a completed feature branch: verify coverage gates, integrate onto `main`, and delete the branch.

## Ship path — permanent team-pr

Always `gh pr create` → verify the head → `gh pr merge --squash --delete-branch --match-head-commit <head-sha>` (Step 6).

## Process

> **Timing:** `bash scripts/bp-timing.sh start release-branch` at invocation; `bash scripts/bp-timing.sh end release-branch` before handoff.

### 1.5 Sync with main

> **HARD GATE** — Do NOT verify or ship a branch that is behind `origin/main`.

```bash
bash scripts/sync-main.sh
```

- Not behind → proceed. ≤10 commits → rebase (`--force-with-lease`); story branches → merge (trial probe first).
- Bookkeeping-only conflicts (`specs/` ledgers) are auto-resolved; code conflicts abort — resolve by judgment, re-run the script.
- After any sync, **re-run Step 1 verification** — a clean sync is not proof the code works on the new base.

### 1. Final verification

```bash
<full test command> && <typecheck command> && <lint command>
git log main...HEAD --oneline | grep -vE "^[a-f0-9]+ (feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\(.+\))?!?: .+$" && echo "❌ Non-conventional commits found" || echo "✅ Commits verified"
# Block AI agent attribution (P1)
git log main...HEAD --format="%B" | grep -qiE 'co[- ]authored[- ]by' && echo "❌ Co-authored-by footer found — blocked" || echo "✅ No AI attribution"
```

- [ ] All tests pass, no type errors, no lint violations, all commits follow Conventional Commits
- [ ] **NO `Co-authored-by` or `Co-Authored-By`** in any commit body — P1 rule (CONVENTIONS.md § Git Attribution). The git hook blocks these.

### 2. Coverage check

- [ ] Overall coverage ≥ 80%; business logic coverage ≥ 95%

### 2a. Security gate

- [ ] `specs/security/REVIEW.md` exists and is fresh (matches current branch diff)

### 2b. Audit-code & Traceability gates (HARD GATES)

- [ ] Run `bash scripts/lib/assert-epic-gate.sh release` (asserts `specs/AUDIT_LATEST.md` passed; blocks release on failure).
- [ ] No unresolved HIGH security findings with confidence ≥ 8 (or documented in `specs/security/EXCEPTIONS.md`).
- [ ] Invoke the `gate-trace` skill. FAIL blocks merge; CONCERNS requires explicit override in `specs/state.yaml`. WAIVED if no matrix available.

> **Adversarial refute framing:** The final pre-merge check is **refute, not rubber-stamp**. Before declaring ready, actively try to disprove traceability completeness — missing story tags, absent verify evidence, stale security review. Only proceed when refutation fails.

### 3. Diff review

- [ ] All commits intentional, no secrets, CONVENTIONS.md compliance

### 4. Decision

Options: **Release (open PR)** / **Keep branch** / **Discard**

### 5. Integrate

Create the PR (Step 6).

### 5.5 Landing bookkeeping (on the branch, before the PR)

Do the post-landing bookkeeping **here, on the feature branch**, so it rides
in the same PR — never as a separate post-merge spec PR:

1. Flip the story row to `done` in `specs/execution-status.yaml`.
2. Release the agent lock in `specs/agent-locks.yaml`.
3. Update `specs/state.yaml` handoff (`next_skill`, gate, story id).
4. Record cycle time on the branch (see [REFERENCE.md](REFERENCE.md#cycle-time-recording)).
5. Commit as one `chore(state): <story-id> release record` commit.

> **Note:** `lead_time_minutes` is measured first-commit → PR creation
> (`--merged-at` defaults to now), not first-commit → merge. The error is
> the PR review window (minutes) against multi-hour lead times — accepted
> in exchange for a single PR.

### 6. Create PR

Create the pull request with a **literal provenance marker** in the body so agent-generated PRs are identifiable and do not rot silently:

```markdown
<!-- bigpowers-provenance: agent-generated -->
```

Place the marker on its own line immediately after the `## Summary` heading. Then verify the exact head and merge directly:

```bash
gh pr create --title "..." --body "$(cat <<'EOF'
## Summary
<!-- bigpowers-provenance: agent-generated -->

- ...

## Test plan
- [ ] ...

EOF
)"
HEAD_SHA=$(gh pr view <pr-number> --json headRefOid --jq .headRefOid)
bash scripts/wait-for-ci.sh --timeout 600 --interval 30 --commit "$HEAD_SHA"
gh pr merge <pr-number> --squash --delete-branch --match-head-commit "$HEAD_SHA"
```

Merge only after CI is green on that exact head; `--match-head-commit` makes the merge fail instead of merging a moved head. No risk tier, no `merge-pr.sh`. Repos without GitHub Actions run their local preflight on `$HEAD_SHA` instead of `wait-for-ci.sh` (e.g. pi-berszi’s `scripts/local-preflight.sh`).

`semantic-release` auto-detects the commit, bumps SemVer, tags the repo, generates release notes.

### 7a. Archive completed epic capsule

> **HARD GATE** — When all epic stories are done (all `done` in `execution-status.yaml`), archive the capsule:

```bash
mv specs/epics/eNN-slug specs/epics/archive/
```

### 7b. CI verification & agent lock release

> **HARD GATE** — Do NOT declare success until CI completes. **Three-independent-facts**: commit landed, workflow green, registry visible — see [REFERENCE.md](REFERENCE.md#three-independent-facts-release).

```bash
bash scripts/wait-for-ci.sh --timeout 600 --interval 30
```

- [ ] CI passes; `release.ci_verified: true` in state.yaml
- On failure: `handoff.next_skill = fix-bug`

### 8. Return to main

`gh pr merge --squash --delete-branch` (Step 6) merges and deletes the branch. Return to `main`. Cycle-time: see [REFERENCE.md](REFERENCE.md#cycle-time).

Report: "Branch released."

## Verify

→ verify: `command -v gh >/dev/null 2>&1 && test -f specs/state.yaml && test -d skills/verify-work`
