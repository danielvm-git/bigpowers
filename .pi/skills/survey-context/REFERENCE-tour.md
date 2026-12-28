# `--tour`: first run

For a first session, or "where do I start?".

The live catalog is generated in [`SKILL-INDEX.md`](../../SKILL-INDEX.md); never hardcode a count.

## Install

```bash
npx bigpowers setup            # one-shot setup
npm install -g bigpowers       # or global install, then: bigpowers setup
```

From source: `git clone`, then `bash scripts/install.sh`. All written output goes to `specs/` in your project.

## The path

```
DISCOVER   survey-context → research-first → elaborate-spec
DESIGN     grill-me / define-language / deepen-architecture
PLAN       plan-release → plan-work
BUILD      kickoff-branch → develop-tdd ←→ delegate-task
PROVE      verify-work → audit-code → request-review
SHIP       release-branch → deploy
BUG        fix-bug
```

`orchestrate-project` drives the whole loop.

## Where to start

| Your situation | Skill |
|----------------|-------|
| New project, nothing set up | `seed-conventions` |
| Existing project, new task | `survey-context` |
| Vague idea | `elaborate-spec` |
| Approved plan | `kickoff-branch` → `develop-tdd` |
| Bug | `fix-bug` |
| Ready for review | `audit-code` |
| Ready to ship | `release-branch` |

Working alone without pull requests: read [profiles/solo-git.md](../../profiles/solo-git.md); `release-branch` then lands with `scripts/land-branch.sh`.

## Tools that read AGENTS.md

**Cline** reads it natively. **Aider** opts in with `read: AGENTS.md` in `.aider.conf.yml` ([Aider-AI/aider](https://github.com/Aider-AI/aider)). **Codex CLI** can take a `.codex/config.toml` from `seed-conventions`, and `install.sh` writes `~/.codex/AGENTS.md`.
