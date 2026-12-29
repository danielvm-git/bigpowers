---
name: audit-ui
model: sonnet
description: "Reviews the UI a story built, new pages and edited screens, by rendering them and checking them against the repo design library, the house style of sibling pages when no library exists, and universal layout and accessibility rules (nothing covered, clipped or overflowing, even spacing, contrast, focus, tap targets), plus marketing rules on marketing pages. Combines code checks on the diff, rendered measurements and a fresh-context screenshot review into a prioritized report (P0 broken, P1 inconsistent, P2 polish) with a fix per finding, then applies the fixes the owner approves and updates the story's tests in the repo's own style. Use after audit-ux (or after develop-tdd when no user-facing behaviour changed) on a story that changed UI, before verify-work, or when the user asks for a UI, design, layout or visual review."
---

<!-- freeze-exception: FORK-014, a fork-only lifecycle skill unrelated to the e54-e59 catalog migration -->

# Audit UI

develop-tdd delivers working behaviour, and audit-ux walks it. audit-ui looks at what that behaviour renders.
UI iteration starts from seeing the built screen, so this step runs after the build and before verify-work.

> **HARD GATE** — Render the changed screens before any verdict. No running app means stop and ask the owner.
>
> **HARD GATE** — Change no product file before the owner gives verdicts on the report.
>
> **HARD GATE** — Do NOT hand off to verify-work while a P0 finding is open.
>
> **HARD GATE** — Every finding carries evidence: a measurement, a screenshot path or a `file:line`.
>
> **HARD GATE** — Never edit, skip or delete a test to make a change pass. Update only tests an accepted finding names.

## Inputs and outputs

| Item | Where |
|---|---|
| Config | `specs/tech-architecture/ui-review.yaml`, from [templates/ui-review.yaml](../../../skills/audit-ui/templates/ui-review.yaml) |
| Rules | [references/RULES-UNIVERSAL.md](../../../skills/audit-ui/references/RULES-UNIVERSAL.md), [references/RULES-MARKETING.md](../../../skills/audit-ui/references/RULES-MARKETING.md); provenance in [references/SOURCES.md](../../../skills/audit-ui/references/SOURCES.md) |
| Tools | `<skill-dir>/scripts/scan-diff.sh` (code checks), `<skill-dir>/scripts/probe-ui.mjs` (rendered checks) |
| Report | `specs/verifications/<story>-ui-review.md`; its front block is what verify-work reads |
| Artifacts | `render.artifacts_dir` (gitignored): screenshots and `probe.json` per round |
| Tasks | The story's `eNNsYY-tasks.yaml`: one `eNNsYYuN` task per accepted finding group |

`<skill-dir>` is this skill's directory. [REFERENCE.md](../../../skills/audit-ui/REFERENCE.md) holds the detail for every step.

## Process

> **Timing:** `bash scripts/bp-timing.sh start audit-ui` at invocation; `bash scripts/bp-timing.sh end audit-ui` before handoff.

### 0. Scope

1. Read `specs/state.yaml` for the active story. Read its spec and its `-tasks.yaml`.
2. List the files changed since `code_checks.base_ref`. Keep the paths that match `ui_paths`.
3. No UI path changed: write the report with `verdict: waived`, set `handoff.ui_review: waived`, hand off to verify-work.

### 1. Sources and Design Read

1. When the config is missing, run `discover-ui-review.mjs` and merge its draft. Ask the owner only for the `NEEDS OWNER` lines. Show its `render` block.
2. Load the design sources in the order of REFERENCE § 2. Read long documents by heading only.
3. Write one Design Read per changed surface. Apply only the rule groups its profile enables.
4. Map the changed files to routes per REFERENCE § 3. Record the route set in the report.

### 2. Code checks

1. Run `bash <skill-dir>/scripts/scan-diff.sh` with the config's base, include, exclude and rules file.
2. Read each changed component against the library: one-off components, raw spacing, missing states.
3. Confirm every candidate in context. Drop a false candidate with its recorded reason.

### 3. Rendered checks

1. Confirm the app answers at `render.base_url`. Otherwise stop and ask the owner to start it.
2. Run `node <skill-dir>/scripts/probe-ui.mjs` on the route set with the config's widths and themes.
3. Add `--text-spacing` and `--forced-colors` on every run.
4. Add `--sample <sibling routes>` when no library covers the changed components.
5. Keep round 1's `probe.json`. Its inventory is the protected baseline for every later round.

### 4. Screenshot review

1. Hand the screenshots to a fresh-context reviewer with the brief in REFERENCE § 6.
2. Compare each changed screen with the story's mockup when one exists.
3. With no subagent available, review in-thread after a cold re-read. Record `in-thread`.

### 5. Report

1. Write the report from the template in REFERENCE § 7. Set `verdict: open`.
2. Merge duplicates into one finding per root cause. List every location under it.
3. Assign each priority from the rule files and from `priority_overrides`.
4. Write a concrete fix per finding. Name the library component or the token to use.

### 6. Owner verdicts

1. Present the findings table once. Ask for every verdict in one message.
2. Record each verdict as accept, reject, later or dismiss, with its reason.
3. Group accepted findings into `eNNsYYuN` tasks with `verify:` commands and `status: failing`.

### 7. Fix and test

1. Fix in `preserve` mode, levers in the order of REFERENCE § 9, with library components and tokens.
2. Write or update tests in the repo's own style, per REFERENCE § 10.
3. Give each behaviour fix a RED test commit before its GREEN fix commit.
4. Treat a test failing outside the accepted findings as a regression. Stop and report it.

### 8. Look again

1. Re-probe with `--compare <round-1 probe.json>`. Fix every U-KEEP finding.
2. Review the changed screens again. Run the story's `verify:` commands and the repo's test tier.
3. Flip each task to `passing` when its verify command exits 0.
4. Stop after round 3 and ask the owner how to proceed.

### 9. Close

1. Close when every finding has a verdict and a status, no P0 is open, and every audit-ui task passes.
2. Set `verdict: pass` in the report. Set `handoff.ui_review: closed` in `specs/state.yaml`.

## Priorities

| P | Means | Blocks |
|---|---|---|
| P0 | Broken: a user cannot see, reach, read or operate something; a WCAG AA failure; a page error; lost wiring | The hand-off to verify-work |
| P1 | Inconsistent: the change breaks the design library or the house style | Until the owner gives a verdict |
| P2 | Polish | Never |

## Red Flags

| Thought | Reality |
|---|---|
| "It looks right at my width." | Phones and wide screens break first. Render every configured width. |
| "The probe is clean, so the screen is fine." | The probe measures. The screenshot review judges hierarchy, states and consistency. Run both. |
| "This test pins the old look; delete it." | Update it in the fix commit and cite the finding ID. |
| "The P0 is small; fix it in the next story." | An open P0 blocks the hand-off. Fix it or dismiss it with evidence. |
| "The mockup is outdated, so ignore it." | Ask the owner. Record the reason in the report. |

## Handoff

Gate: CLOSED (or WAIVED) -> next: verify-work
Writes: state.yaml handoff.next_skill = verify-work; handoff.ui_review = closed | waived

## Verify

→ verify: `bash skills/audit-ui/scripts/scan-diff.sh --self-test && node skills/audit-ui/scripts/discover-ui-review.mjs --self-test && grep -q 'probe-ui.mjs' skills/audit-ui/SKILL.md && echo OK`

---

# audit-ui — Reference

`<skill-dir>` is this skill's directory. A bare `scripts/` path is the project's own scripts folder.

## 1. Config

The config is universal. Every key has a default in [templates/ui-review.yaml](../../../skills/audit-ui/templates/ui-review.yaml);
a repo file only carries the keys that differ. The two skills read one file.
On the first run, run `node <skill-dir>/scripts/discover-ui-review.mjs` and merge its draft.
The script reads the repo's package files, Playwright config, Docker wrappers, design documents
and `.env.example`. It invents nothing: a value it cannot see stays empty with a `NEEDS OWNER` comment.
Ask the owner only for those lines. Show the `render` block before the first probe.

| Key | Holds |
|---|---|
| `ui_paths` | Which changed files count as UI: `include` and `exclude` regexes, `extensions` |
| `design_sources` | The design library, highest authority first; `sections` limits a long document to its gate-carrying headings |
| `surfaces` | Route regex to Design Read profile (`product-ui`, `marketing`, `email`, `internal`) and its read line |
| `exemptions` | Rules switched off for a route, each with its recorded reason |
| `route_map`, `route_samples` | Changed path to routes; sample values for dynamic segments |
| `render` | `base_url`, how to start the app, widths, themes, `theme_attr`, auth, `runner`, `sample_routes`, `artifacts_dir` |
| `code_checks` | `base_ref`, token files to exclude, an extra house-rules TSV |
| `priority_overrides` | Raised priorities per rule ID (never lowers a WCAG-backed P0) |
| `tests` | Unit and e2e commands, the Preflight tier, `style_examples` to copy |

## 2. Sources and the Design Read

Load sources in this order; a higher source wins a conflict, except WCAG-backed rules, which always hold.

| Tier | Source | When |
|---|---|---|
| 1 | `design_sources`; else discover `specs/tech-architecture/DESIGN_LATEST.md` (from `extract-design`), `DESIGN.md`, `specs/designs/*design-system*`, a `components/ui` folder, a `/design-system` route, the story's own mockups | Always, when any exists |
| 2 | House style of 2 or 3 sibling pages of the same profile (`<skill-dir>/scripts/probe-ui.mjs --sample`) | When tier 1 is missing or silent on a component |
| 3 | [references/RULES-UNIVERSAL.md](../../../skills/audit-ui/references/RULES-UNIVERSAL.md) | Always |
| 4 | [references/RULES-MARKETING.md](../../../skills/audit-ui/references/RULES-MARKETING.md) | Marketing surfaces only |

Read long documents by heading: `grep -n '^#' <doc>`, then open only the configured sections.
State one Design Read per surface before any rule fires: `profile · audience · mood`.
Apply only the rule groups that profile enables.

## 3. Changed routes

| Stack | Changed file | Route |
|---|---|---|
| Next.js app router | `app/(group)/invoices/[id]/page.tsx` | `/invoices/<sample id>` (route groups dropped) |
| Next.js pages router | `pages/invoices/index.tsx` | `/invoices` |
| SvelteKit | `src/routes/invoices/+page.svelte` | `/invoices` |
| Nuxt | `pages/invoices.vue` | `/invoices` |
| Static HTML | `public/about.html` | `/about.html` |

A changed shared component renders on every page that imports it.
Find the importers with `grep -rl` and probe at most five of their routes; record the choice.
Add every URL the story's UAT steps name. List the final route set in the report.

## 4. Running the checks

Code checks (added lines only; one TSV row per candidate: rule, priority, `path:line`, message, snippet):

```bash
bash <skill-dir>/scripts/scan-diff.sh --base origin/main --include '^apps/web/' --exclude 'globals\.css$' --rules specs/tech-architecture/ui-rules.tsv
```

Rendered probe (writes `probe.json` and full-page screenshots to `--out`):

```bash
AUDIT_UI_PLAYWRIGHT=<dir with playwright installed> node <skill-dir>/scripts/probe-ui.mjs \
  --base http://localhost:3000 --routes /invoices,/invoices/new --widths 320,375,768,1024,1440 \
  --themes light,dark --theme-attr data-theme --storage-state .audit-ui/auth.json \
  --text-spacing --forced-colors --out .audit-ui/<story>/round-1
# later rounds add: --compare .audit-ui/<story>/round-1/probe.json
# no design library: add --sample /settings,/customers
```

In Docker (the repo's e2e image, so fonts and browser match its tests):

```bash
docker run --rm --network host -v "<skill-dir>/scripts:/aui:ro" -v "$PWD/.audit-ui:/out" -w /work \
  mcr.microsoft.com/playwright:v1.63.0-jammy sh -c 'npm init -y >/dev/null && npm i playwright@1.63.0 >/dev/null \
  && node /aui/probe-ui.mjs --base http://<host>:<port> --routes /invoices --out /out/<story>/round-1'
```

| Exit | Meaning |
|---|---|
| 0 | Ran; findings are data in `probe.json` |
| 2 | Bad flag, or no Playwright or browser (the message carries the remediation) |
| 3 | A route failed to load (`routeErrors`): start the app or fix the route map |

`probe.json`: `runs[]` (route, width, theme, screenshot, `findings[]`, `counts`, `unknownBackgrounds`), `inventory`, `houseStyle`, `keep`, `routeErrors`, `summary`.
Every finding carries `rule`, `priority`, `element`, `evidence`.
`counts` holds the full per-rule count; `findings` keeps the first 12 per rule.
`unknownBackgrounds` counts text over images or gradients: the screenshot review judges those.

## 5. Priorities

| P | Means | Gate |
|---|---|---|
| P0 | A user cannot see, reach, read or operate something; a WCAG AA failure; a page error; a lost link, field or test hook | Blocks the hand-off to verify-work |
| P1 | The change breaks the design library or the house style; a Reflex-class generated tell | Fixed, or a recorded owner verdict |
| P2 | Polish | Listed; the owner picks |

Merge duplicates into one finding per root cause and list every location under it.
Confirm each code candidate in context before reporting it.
Dismiss a candidate only with evidence, recorded in the report.

## 6. Screenshot review brief

Hand a fresh reviewer (a subagent with no inherited context) exactly this brief and these inputs.

> You review screens you did not build. Nobody tells you why anything looks the way it does.
> Your inputs: the screenshots, the Design Read per surface, the rule files, the story's mockup.
> You also get the probe's findings. Do not repeat them.
> Look at every screenshot before you open any source file. Open source only to locate a finding.
> Write one word on the first line: `recapture`, `fix` or `ship`.
> `recapture` means a shot is blank or wrong. List those shots and stop.
> Then write at most eight findings, worst first, one line each.
> Each line names the rule ID or plain defect, the route, width and theme, the element, and your fix.
> On a product screen, ask what a fluent user of this kind of tool asks.
> Is the hierarchy clear? Is the density even? Does every control and table work on a phone?
> Are the loading, empty and error states there?
> Close with one line naming what the fixes must not dilute. Do not fix anything.

With no subagent available, review in-thread after re-reading the screenshots cold. Record `in-thread` in the report.

## 7. Report template

Write `specs/verifications/<story>-ui-review.md`. verify-work reads the front block.

```markdown
---
story: e12s32
verdict: open          # pass | open | waived
round: 2
open: { P0: 0, P1: 1, P2: 3 }
---
# UI review: e12s32, <story title>

| Field | Value |
|---|---|
| Design Read | product-ui, <audience>, <mood> |
| Sources | <tier 1 files and sections>; RULES-UNIVERSAL |
| Rendered | 3 routes x 5 widths x 2 themes; <artifacts>/round-2/probe.json |
| Screenshot review | subagent |

## Findings
| ID | P | Rule | Where | Evidence | Suggested fix | Verdict | Status |
|---|---|---|---|---|---|---|---|
| UI-1 | P0 | U-CLR-1 | /invoices at 375, light, `p.muted "No results"` | 3.9:1 on surface-muted | use the `foreground-2` token (7.4:1) | accept | fixed in <sha> (e12s32u1) |

## Checked clean
## Not checked, and why
## Protected inventory (round-1 inventory against the last round: U-KEEP findings)
## Test changes (file, change, finding)
## Rounds (round, new, fixed, open P0/P1/P2)
```

## 8. Approval and the task ledger

Present the findings table once and ask for all verdicts in one message.

| Verdict | Means |
|---|---|
| accept | Fix it in this story |
| reject | Not a defect for this product; the owner's reason is recorded |
| later | Real, out of this story; lands as a follow-up with its reason |
| dismiss | False positive; the evidence is recorded |

A P0 closes only as fixed or dismissed. Group accepted findings by component into tasks in `eNNsYY-tasks.yaml`:

```yaml
  - id: e12s32u1
    description: "audit-ui UI-1, UI-4: empty-state text on the invoice list reaches 4.5:1 (U-CLR-1)"
    verify: "npx vitest run apps/web/app/invoices/invoice-list.test.tsx"
    status: failing
```

## 9. Fixing

- Mode `preserve`: keep content, routes, anchors, nav labels, field names and order, legal copy, shortcuts and every `data-testid`.
- Apply levers in order: type, colour, spacing, states, motion, then layout. The layout lever needs the owner's recorded reason.
- Fix with the library's components and tokens. A missing library piece goes to the owner first.
- One commit per task: `fix(ui): <what changed> (UI-1, UI-4)`.

## 10. Tests in the repo's style

Find the style first: the test file nearest each changed file, else `tests.style_examples`.
Copy its runner, folder, file naming, assertion style, builders and header comments.

| Finding kind | Test work |
|---|---|
| Behaviour (a state, a label, an aria attribute, a key binding) | RED test commit, then GREEN fix commit; prove RED with `bash scripts/verify-tdd-red-commit.sh` |
| Look (a token, spacing, a class) | Update the tests that pin the old look in the same commit; cite the finding ID |
| Rule (a pattern the owner adopts as a house rule) | Extend the repo's census or ratchet test, else add one in its style |
| E2E oracle (text, selector or visual an e2e scenario reads) | Update that scenario's assertion; never rename a `data-testid` |

Never delete a test, skip a test, or weaken an assertion that no accepted finding names.
A test failing for any other reason is a regression: stop and report it.

## 11. Rounds and closing

Each round after a fix:

- Re-probe with `--compare <round-1>/probe.json`.
- Review the changed screens only.
- Run the story's `verify:` commands and the repo's test tier.
- Flip each task to `passing` when its verify command exits 0.

Stop after round 3 and ask the owner.

Close when every finding has a verdict and a status, no P0 is open, and every audit-ui task is passing.
Then set the front block to `verdict: pass`.
verify-work blocks on an open P0, or on a P1 without a verdict.

## 12. Self-tests

```bash
bash <skill-dir>/scripts/scan-diff.sh --self-test                         # no browser; under a second
AUDIT_UI_PLAYWRIGHT=<dir> node <skill-dir>/scripts/probe-ui.mjs --self-test  # renders fixtures/probe-*.html
```
