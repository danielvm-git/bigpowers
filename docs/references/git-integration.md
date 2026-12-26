# Git Integration: Commit Strategy, Worktrees, Hooks

**Purpose:** Document git workflows and conventions for Bigpowers orchestration.

---

## Commit Message Format (Conventional Commits)

**Format:** `<type>(<scope>): <subject>`

### Types
- `feat` — New feature
- `fix` — Bug fix
- `refactor` — Code restructuring (no behavior change)
- `test` — Test-only changes
- `docs` — Documentation only
- `chore` — Dependencies, build, config
- `perf` — Performance optimization

### Scope
- Optional, but recommended
- Skill name, module, or affected area
- Example: `feat(plan-work): add slopcheck integration`

### Subject
- Imperative mood ("add" not "adds" or "added")
- No period at end
- <50 characters
- Lowercase

### Body
- Optional, but recommended for non-trivial changes
- Explain WHY, not WHAT
- Wrap at 72 characters
- Separate from subject with blank line

### Example

```
feat(v2.0.0): orchestrate skill + context isolation

- Add orchestrate skill enforcing 6-phase core loop with gates
- Implement context isolation (fresh 200K per skill spawn)
- Add slopcheck security gate before package recommendations
- Update 5 core skills with explicit files_to_read sections
- Generate 11 reference library documents

This enables production-grade orchestration with hard gates,
preventing scope creep and ensuring consistent quality.

Fixes #456 (GitHub issue)
```

---

## Branching Strategy (Automated Semantic Release)

### Main Branch Rules
- `main` is the canonical source of truth and the only branch that triggers production releases.
- **NEVER** commit directly to `main`. All changes must arrive via a Pull Request.
- **Releases are automated**: Every merge to `main` triggers `semantic-release`, which analyzes the commit history, determines the version bump (SemVer), creates a Git tag, and generates a changelog.
- **Tags**: Automated tags use the `vX.Y.Z` format.

### Feature Branches
```bash
# 1. Create feature branch from main
git checkout -b feat/orchestrate-skill

# 2. Commit frequently using Conventional Commits
git commit -m "feat(orchestrate): add 6-phase core loop"
git commit -m "fix(orchestrate): handle null context"

# 3. Keep branch up to date
git fetch origin main
git rebase origin/main

# 4. Create PR
gh pr create --title "feat(orchestrate): add 6-phase core loop" --body "..."
```

### The Release Process (CI-Driven)
Manual release branches (`release/v1.0.0`) are **deprecated**. Versioning is reactive:
1. **Merge**: When a PR is merged via **Squash and Merge**, the PR title is used as the commit message.
2. **Analysis**: `semantic-release` runs on the CI for the `main` branch.
3. **Automated Bump**: 
   - `fix:` commits → **Patch** bump (1.0.0 → 1.0.1)
   - `feat:` commits → **Minor** bump (1.0.0 → 1.1.0)
   - `BREAKING CHANGE:` or `!:` → **Major** bump (1.0.0 → 2.0.0)

---

## Worktree Usage (Parallel Work)

**Use Case:** Work on v2.0.0 features while keeping main stable

```bash
# Create worktree for feature development
git worktree add -b feat/orchestrate .claude/worktrees/orchestrate

# Now you have two independent working directories:
#   ~/Developer/skills (main)
#   ~/.claude/worktrees/orchestrate (feat/orchestrate)

# Work in feature worktree
cd ~/.claude/worktrees/orchestrate
# ... make changes ...
git commit -m "feat(orchestrate): ..."

# Meanwhile, main remains untouched for hotfixes/releases
cd ~/Developer/skills
git checkout -b fix/security-issue
# ... fix hotfix ...
git commit -m "fix(security): ..."
git push origin main

# Back to feature worktree
cd ~/.claude/worktrees/orchestrate
git rebase origin/main  # Bring in hotfix

# Clean up worktree after feature complete
git worktree remove .claude/worktrees/orchestrate
```

**Note:** `land-branch.sh` squash-merges the feature branch, so `git branch -d`
afterward always fails ("not fully merged" — expected for a squash). Use
`-D`, but `guard-git`'s hook blocks agents from running it directly — leave
the orphaned local branch for the human to delete rather than fighting the
hook.

---

## Pre-Commit Hooks

**Purpose:** Prevent common mistakes before they get committed

```bash
# .git/hooks/pre-commit (make executable: chmod +x)
#!/bin/bash

set -e

# Check 1: No hardcoded secrets
if git diff --cached | grep -i "password\|api.key\|secret"; then
  echo "❌ ERROR: Hardcoded secret detected. Remove before committing."
  exit 1
fi

# Check 2: No console.log in production code
if git diff --cached -- src/ | grep "console.log"; then
  echo "❌ ERROR: console.log in production code. Remove before committing."
  exit 1
fi

# Check 3: Run linter
npx eslint src/ || (
  echo "❌ ERROR: ESLint failed. Fix issues before committing."
  exit 1
)

# Check 4: Run tests
npm test || (
  echo "❌ ERROR: Tests failed. Fix before committing."
  exit 1
)

echo "✅ All pre-commit checks passed"
```

---

## Merge Conflicts (Resolution Strategy)

**Prevention:** sync early, sync often — but sync by *merge* for
story branches, by *rebase* only for short, unreviewed branches.
Replaying ~100 story commits through a rebase multiplies bookkeeping
conflicts for no benefit.

```bash
# Before creating a PR (release-branch Step 1.5):
bash scripts/sync-main.sh
#   - ≤10 commits: rebase onto origin/main
#   - story branch: trial merge (--no-commit) lists conflicts first,
#     then merges; bookkeeping-only conflicts are auto-resolved
#   - code conflicts: script aborts, resolve by judgment
```

**Bookkeeping vs code.** Most conflicts are in `specs/` ledgers
(`state.yaml`, `execution-status.yaml`, `agent-locks.yaml`) — both
sides append/overwrite the same fields, which is not real contention:

- `agent-locks.yaml` — append-only: union, keep both sides.
- `state.yaml` / `execution-status.yaml` — three-way merge: scalars
  keep ours, narrative fields (`handoff`, `notes`) keep both.
- Generated artifacts (`traceability-matrix.json`, `codebase-wiki/`) —
  regenerate after the sync, never hand-merge.
- **Code files** — resolve by judgment: inspect `HEAD` vs
  `origin/main` vs merge-base, pick/combine, re-run verification.

**Pushing after a rebase:** `git push --force-with-lease` — never bare
`git push -f` (it overwrites commits you have not seen).

**After any sync:** re-run verification. A clean sync is not proof
the code works on the new base.

---

## Tagging & Versioning

**Tag Convention:** `vMAJOR.MINOR.PATCH` (semantic versioning)

```bash
# Tag for release
git tag -a v2.0.0 -m "Release v2.0.0: Orchestration + Reference Library"

# Tag for checkpoints (internal)
git tag -a v2.0.0-rc1 -m "v2.0.0 Release Candidate 1"

# Push tags
git push origin --tags

# List tags
git tag -l
```

**Semantic Versioning Rules:**
- MAJOR: Breaking changes (v1.x → v2.0.0)
- MINOR: New features (v2.0.0 → v2.1.0)
- PATCH: Bug fixes (v2.0.0 → v2.0.1)

---

## Workflow Integration in Bigpowers

### Step 1: Create Feature Branch (Plan Phase)
```bash
git checkout -b feat/v2.0-orchestration
# Start work on v2.0.0
```

### Step 2: Commit Frequently (Build Phase)
```bash
git commit -m "feat(orchestrate): add 6-phase core loop"
git commit -m "feat(orchestrate): add gate enforcement"
git commit -m "feat(orchestrate): add state tracking"
# Each commit is a verifiable checkpoint
```

### Step 3: Create PR (Verify Phase)
```bash
gh pr create --title "feat(v2.0.0): orchestration + reference library" \
             --body "..."
# Triggers CI/CD (compliance audits, tests)
```

### Step 4: Code Review (Verify Phase)
```bash
# Reviewer runs request-review
# Quality score must be ≥94%
# Compliance audit must pass
```

### Step 5: Merge & Tag (Release Phase)
```bash
git rebase origin/main
git checkout main
git merge feat/v2.0-orchestration
git tag -a v2.0.0 -m "Release v2.0.0"
git push origin main --tags
```

---

## Common Git Commands

```bash
# Check status
git status

# View recent commits
git log --oneline -10

# See what changed
git diff

# See what changed in staged files
git diff --cached

# Undo last commit (keep changes)
git reset --soft HEAD~1

# Undo last commit (discard changes)
git reset --hard HEAD~1

# Stash changes (for temporary work switching)
git stash
# ... switch to another branch ...
git stash pop

# Create and switch to branch
git checkout -b feat/new-feature

# Switch back to main
git checkout main

# Bring in commits from another branch
git rebase origin/main

# Push with tracking
git push -u origin feat/new-feature
```

---

## See Also

- CONVENTIONS.md — More git rules (no `git push --force`, etc.)
- orchestration.md — When does git happen? (Release phase)
- execute-plan (SKILL.md) — Creates commits during Build phase
- release-branch (SKILL.md) — Tags and pushes during Release phase
- verify: git log --oneline | head -10
