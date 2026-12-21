# ADR-0008: Merge Authority Follows File-Path Risk, Failing Closed

**Status:** Accepted
**Date:** 2026-12-20
**Epic:** e94 (Merge by risk)

## Context

`release-branch` lets the agent merge any PR once its own gates pass. Nothing separates a docs
edit from a change to the hook that blocks the agent. The ruleset on `main` requires no checks,
so the agent path is the only place a merge rule can live. PR #245 merged before its checks
finished.

P0-P3 already exist, but they set how deeply to verify. They say nothing about who may merge.

## Decision

Merge authority is a second axis, `low | medium | high`, separate from P0-P3.

- The tier of a PR is the highest tier of any file it changes. Per file, the first matching rule in
  `specs/risk-paths.yaml` wins.
- **Fail closed.** A classifier that cannot decide must fail closed, so `default` must be `high`. An unknown path, a name that is not a clean relative
  path, an empty file list, a list at the API cap, a policy that does not parse, and any error all
  give `high`.
- Renames count under the old and new path.
- Only files that `sync-skills.sh` regenerates are ignored, in exact shapes (`.cursor/rules/*.mdc`, `.pi/prompts/*.md`, `.pi/skills/**`), because only those are covered by the CI
  drift gate. Probed on 2026-12-20: it does not regenerate the Gemini extension hooks, `README.md`
  or `website/src/content/docs`, so those are classified like any other path.
- The policy file and the classifier are `high`. In PR mode the policy is read from the base ref
  (`--policy-ref`), so a PR cannot loosen the rule it is judged by.
- The agent merges `low` and `medium` through one script after CI is green on the head commit. A
  `high` PR is handed to the human with the reasons and the command.

## Evidence

The classifier replayed on the last 40 merged PRs (2026-11-06 to 2026-12-20), with the policy as
accepted here:

| Tier | PRs |
|------|-----|
| low | 7 |
| medium | 2 |
| high | 31 |

All 11 PRs that touched `hooks/` or `.github/workflows/` are high. The agent would have merged 9 of
40 (23%). Most of the work in this period was on gates, hooks, CI and the installer, which are the
files this policy protects. Expect less autonomy than in an application repository. The number is
a measurement, not a target.

What drives `high` (a PR can have several causes): any script, test or input of a check (24 PRs), the merge and
gate scripts (15), `package.json` and `.npmignore` (13), the installer and sync scripts (10), CI workflows
(6), hooks (5). Review round 1 of PR 275 moved all of `scripts/`, `tests/` and the inputs of the checks
(`specs/verifications/features`, `steps`, `fixtures`) to `high`: CI and `npm run compliance` run them, so an
agent that could edit one and merge on its own green run would defeat the tier. The measured autonomy
barely moved (9 of 40 became 11 of 40 on a newer window), because the sensitive PRs were already high.
The owner's decisions after review (below) moved one skills PR and one doctrine PR to high: 9 of 40.

## Owner decisions after review (PR 275)

- **`skills/**` is high.** A skill's text is what the agent executes (CLAUDE.md, Workflow Mandate), so it
  is agent instruction like `CLAUDE.md`.
- **The doctrine is high:** `docs/PRINCIPLES.md`, `docs/references/**`, `specs/adr/**`, `constitution.md`
  and `CONVENTIONS.md`. `constitution.md` synthesizes them and they govern every agent.
- **Instruction file names match in any case** (`ignore_case: true` on the rule): macOS serves
  `claude.md` as `CLAUDE.md`.
- **The hook is a best-effort barrier** against accidental risky commands, not a complete defense against
  adversarial spellings. Five blind review rounds kept finding new spellings; the iteration-5 classes are
  open bugs (`BUG-2026-12-21-guard-*`, `BUG-2026-12-21-omp-guard-handler-throws`). The boundary is the
  ruleset of `main` with required status checks.
- **The `land-branch.sh` pseudo-terminal limit is accepted**, for the same reason.
- **The long commit subjects on the branch stay**: rewriting them needs a force push, and the squash
  merge replaces them.

## Alternatives considered

- **Reuse P0-P3.** Rejected: a P0 story can be a docs change and a P3 story can be a script that
  gates releases. Verification depth and merge authority answer different questions.
- **Judge the diff content (additions only, size, an LLM review).** Rejected for now: paths are
  cheap, deterministic and testable; content rules can refine a tier later.
- **Rely on the GitHub ruleset alone.** Not enough: it is the owner's setting and applies to
  humans too. It remains the recommended boundary; this rule is the agent-side barrier.
- **Treat `medium` as `high`.** Open. The source flow lets the agent merge medium. Only 2 of 40
  PRs are medium here, so the choice moves little today.

## Consequences

- A new directory or root file is `high` until someone names it. That costs one edit to the policy.
- Editing the policy is a `high` PR, so the human always decides what the agent may merge.
- The hook is a best-effort barrier, not a boundary: a host without it, a human shell, or an adversarial
  spelling can still merge. The ruleset with required status checks is the boundary.
