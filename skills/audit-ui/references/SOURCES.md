# audit-ui — Sources

Where the rules in [RULES-UNIVERSAL.md](RULES-UNIVERSAL.md) and
[RULES-MARKETING.md](RULES-MARKETING.md) come from, what was taken, and what was not.
The rule files and the scripts are written for bigpowers (FORK-014): the packs were read,
not vendored. No pack text or code is copied; ideas and thresholds are restated, and
measurement methods are reimplemented. The packs stay upstream; audit-ui never downloads
them at run time.

The precedent is ebilling's own extracts (`specs/designs/e18s07-anti-slop-extract.md`,
`e18s07-mwg-extract.md`, and the Hallmark audit records), which read the same three
packs at the same pins for one product. This file does the same job for any repo.

## The packs

| Pack | Pin | Licence | Read |
|---|---|---|---|
| Hallmark (`github.com/Nutlope/hallmark`) | `04977e15f3dfd6ee4b74c887dac3eb52665d6c92` | MIT | `references/gates.md` in full; `flow.md` § App screens; `interaction-and-states.md`; `responsive.md`; `redesign.md`; `craft.md` § 1 to § 3 and § 9; `review-finish.md`; `review-hero.md`; the render tier of `sloplint-render.mjs` and `capture.mjs` |
| modern-web-guidance (`github.com/GoogleChrome/modern-web-guidance`) | `2b4aa13a72dd47cd135b06ce5abfccd92e19b24f` | Apache-2.0 | `accessibility`, `respect-os-text-scale`, `form-factor-adaptation`, `natural-interactions`, `color`, `typography`, `responsive-design`, `single-line-overflow`, `state-aware-sticky-headers`, `viewport-aware-dropdowns`, `responsive-table`, `forms`; the index of all 238 guides |
| anti-slop-frontend (npm `@blackbelt-technology/anti-slop-frontend`) | `0.11.0` (registry integrity verified), upstream `Leonxlnx/taste-skill@18dfc928` | MIT | all four skills, `README.md`, `UPSTREAM.md` |

## Hallmark

| Taken | Detail |
|---|---|
| Tier model | Floor (never waived), Reflex (fixed, or waived with a reason that names this page), Finish (reported and answered). It became P0, P1, P2, and the rule that a repo never lowers a WCAG-backed P0 |
| Product-screen gates | 4, 10a, 15, 18, 24a, 25, 26a, 26b, 27, 30a, 30b, 33, 34, 39a, 40, 46a, 48, 49a, 49b, 50, 56, 62, 67, 70, 71, 72, 73, 74, 75, 76; Finish checks F4, F6, F12, F14, F17, F21, F25, F26 |
| App-screen scope | Which gates step aside on product screens; the four states every data region owes (loading, empty, error, full) |
| Measurement methods (reimplemented) | Text under another element: `elementFromPoint` at the centre of each text run, pinned chrome and transparent pseudo-element overlays excused (73); the cramped box (72); the crowded head (71); control labels that wrap (49) |
| Capture discipline | Wait for fonts and two animation frames; force lazy images to load; scroll the page through once; shoot reduced-motion end states |
| Fresh-context review | A reviewer that did not build the page; screenshots first, source only to locate a finding; one opening word; at most eight ranked findings; never fixes anything |
| Redesign *polish* depth | Keep content, wiring and test hooks; fix only what a rule names; record what the page had and check it after (`--compare`, U-KEEP); never edit a test to make the change pass |
| Marketing-only gates | Restated in RULES-MARKETING.md: 2a, 3, 6a, 6b, 8, 19, 29, 42, 44b, 44d, 54, 58, 59, 63, 66, 69, 77, 79, 80, 81, 83, 85, F20 |

| Not taken | Why |
|---|---|
| Themes, genres, page shapes (macrostructures), direction and dealing | They build pages; they do not review them |
| Photo library and image generation | Same |
| CSS stamp, waiver comments, build log, fingerprint (20, 8 and 32 as ledger rules); the pre-emit critique | Bound to Hallmark's own build record |
| `sloplint.mjs` itself (4,400 lines) | Bound to Hallmark's stamp conventions. A repo with a Hallmark copy runs it through `ui-review.yaml` (`packs`), outside this skill |

## modern-web-guidance

| Taken | Detail |
|---|---|
| WCAG thresholds as P0 rules | 24x24 targets with the spacing exception (2.5.8); a visible focus indicator at 3:1, drawn as an `outline` on `:focus-visible` (2.4.7, 1.4.11); 3:1 for field boundaries and states (1.4.11); reflow at 320px (1.4.10); text resize and text spacing, so no fixed heights on text containers (1.4.4, 1.4.12) |
| Menus and keys | No hover-only reveal or menu; Esc closes |
| States | A selected state is never a fill alone (forced colours drop fills and shadows) |
| Names | Icon-only buttons carry a name; a horizontal scroller is named and focusable |
| Tables | `caption` or name, `th scope`, `aria-sort` only on the sorted column |
| Feedback | A toast is never the only carrier of a result |
| Fields | Identifier and amount fields use `inputmode` and `autocomplete`, never `type="number"` |
| Sticky headers | A sticky header never covers focus |
| Truncation | Detect it (`scrollWidth` past `clientWidth`); require a way to read the full text; never ellipsis-truncate a heading |

| Not taken | Why |
|---|---|
| Platform-API how-to guides (popover, anchor positioning, invoker commands, view and scroll-driven transitions, container-query recipes) | They serve building, not reviewing |
| Performance, security, PWA, WebAssembly and built-in-AI guides | Same |
| The runtime `npx modern-web-guidance` search | audit-ui never downloads at run time |

## anti-slop-frontend

| Taken | Detail |
|---|---|
| Design Read | One line naming the surface profile (`product-ui`, `marketing`, `new-site`), audience and mood, declared before any rule fires. The profile decides which rule groups apply |
| Part A, the universal tells | One accent and one neutral temperature; obviously fake sample data; div-built fake screenshots and hand-drawn icons; loading, empty and error states; one z-index scale; animate only transform and opacity |
| T1 and T3 | The diff-scoped count of raw colour literals on added lines (the model for `scan-diff.sh`); one screenshot set per theme the project ships |
| anti-slop-redesign | Mode `preserve` by default for product screens; audit before the first edit; levers in order (type, colour, spacing, states, motion, layout); run the tests after each lever |
| Never change silently | Routes and anchors, nav labels, field names and order, brand marks, legal copy, keyboard shortcuts, `data-testid` |
| Part B | Marketing pages only, restated in RULES-MARKETING.md |

| Not taken | Why |
|---|---|
| `anti-slop-image-direction`, `anti-slop-brandkit` | They generate material; they never review it |
| The three dials as pass or fail checks | Kept only as Design Read context |
| Font-taste bans (Inter as default, serif as default), the pure-white ban | Taste, not defects (ebilling keeps `#ffffff` on purpose) |

## Conflicts between the packs, resolved

| Topic | Hallmark | modern-web-guidance | audit-ui |
|---|---|---|---|
| Horizontal overflow | `overflow-x: clip` on html and body (34) | never clip html or body: content past the edge is lost | Measure each element against the viewport edge; html/body clipping hides overflow without fixing it, so the element still fails (U-VIS-5) |
| Target size | 44x44 for anything a finger reaches | 24x24 (WCAG 2.5.8 AA) with the spacing exception | Under 24 is P0 (U-CTL-7); controls under 44 at touch widths are one P2 note (U-CTL-8) |
| Focus ring | an outline at 3:1, instant | an outline on `:focus-visible`; forced colours drop box-shadow | Judged by pixels; outline contrast decides only when the outline is the sole change (U-FOC-1); a box-shadow ring with no outline is P1 (U-FOC-2) |
| Control height | app 32 to 40px, marketing 44 to 52px (39b) | none | The repo design library decides; no generic rule |

## Lessons from real pages (probe calibration)

The probe was run on GOV.UK and tailwindcss.com before release; each false positive found
there became a rule refinement. GOV.UK ends with zero P0 and P1 findings.

| Pattern | Seen on | Refinement |
|---|---|---|
| Stretched-link overlay (a transparent `::after` over a whole card) | GOV.UK cards | A hit outside the top element's box with clear pseudo-elements is excused (U-VIS-1) |
| Screen-reader-only text inside a control | GOV.UK menu toggles | Line counts and box edges read visible text only (U-FIT-3, U-SPC-5) |
| Transparent outline plus a fill change (the forced-colours pattern) | GOV.UK links | Outline contrast decides only when the outline is the only change (U-FOC-1) |
| A designed bleed clipped by an ancestor | tailwindcss.com | Overflow contained by an ancestor below body is not U-VIS-5 |
| A borderless input inside a framing wrapper | tailwindcss.com search | A wrapper that hugs the field counts as its boundary (U-CLR-2) |
| A logo link named by its svg's `aria-label` | tailwindcss.com sponsors | Picture names count toward the accessible name (U-CTL-9) |
| Utility inputs with `tabindex="-1"` under `aria-hidden` | tailwindcss.com | Only keyboard-reachable controls count (U-FOC-7); hidden controls skip name and target checks |
| Shared chrome (header logo) on every page | GOV.UK | Elements present on the sibling pages are never house-style deviations (U-CON-1) |
