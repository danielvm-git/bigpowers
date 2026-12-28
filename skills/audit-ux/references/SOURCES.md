# audit-ux sources

<!-- DRAFT for owner review. Credits, licences and decisions behind UX-RULES.md, UX-PATTERNS.md, WALK-METHOD.md and fixtures/test-values.json. -->

audit-ux restates every rule and pattern in its own words. It copies no text and no code from these sources. The one exception is a short subset of strings from the Big List of Naughty Strings in `fixtures/test-values.json`, under its MIT licence. All pages were read on 2026-12-28.

## Source keys

| Key | Source | Location | Licence or terms | Used for |
|---|---|---|---|---|
| ATL-FORM | Atlassian Design System, Form usage | atlassian.design/components/form/usage | Proprietary; cited, paraphrased | Smart defaults; no random defaults |
| BLNS | Big List of Naughty Strings, commit `db33ec7b1d5d` | github.com/minimaxir/big-list-of-naughty-strings | MIT, Copyright (c) 2015-2020 Max Woolf | Test-value subset; the `%` and `_` search check |
| BS | Bastien and Scapin, Ergonomic Criteria v2.1, INRIA report 156 (1993) | INRIA technical report | Research report; cited | Minimal actions; information density |
| CAM-SEARCH | Camunda design system, Global search | camunda.github.io/design-system | Unverified; cited, paraphrased | Recent items; only actions the user can run; no-results versus failure |
| CB-LOAD | Carbon Design System, Loading pattern | carbondesignsystem.com/building-blocks/core/patterns/loading | Apache-2.0 (repository) | Skeleton versus spinner; progressive loading |
| CB-NOTIF | Carbon Design System, Notifications pattern | carbondesignsystem.com/building-blocks/core/patterns/notifications | Apache-2.0 (repository) | Notification types and persistence |
| CB-TABLE | Carbon Design System, Data table | carbondesignsystem.com/building-blocks/core/components/data-table/guidelines | Apache-2.0 (repository) | Batch actions; pagination placement |
| CLDR | Unicode CLDR collation and number formats, via ICU 78.2 `Intl` | cldr.unicode.org | Unicode licence | Hungarian sort order and number and date formats |
| CS-CREATE | Cloudscape, Create resource | cloudscape.design/patterns/resource-management/create | Components Apache-2.0; site terms unverified; paraphrased | Dialog, one page or steps by field count |
| CS-DEL | Cloudscape, Delete patterns and Delete with additional confirmation | cloudscape.design/patterns/resource-management/delete | As CS-CREATE | Three friction levels by severity |
| CS-EMPTY | Cloudscape, Empty states | cloudscape.design/patterns/general/empty-states | As CS-CREATE | Empty versus zero results; resource counter; empty value placeholder |
| CS-LOAD | Cloudscape, Loading and refreshing | cloudscape.design/patterns/general/loading-and-refreshing | As CS-CREATE | Refresh keeps data; refresh time; failure states |
| CS-PAT | Cloudscape, Patterns index: inline edit, filter persistence, saved filter sets, density settings, disabled and read-only states | cloudscape.design/patterns | As CS-CREATE | Pattern names and intent |
| CS-UNSAVED | Cloudscape, Communicating unsaved changes | cloudscape.design/patterns/general/unsaved-changes | As CS-CREATE | In-page and browser warnings; warn only on real risk |
| FIO-DRAFT | SAP Fiori, Draft handling | sap.com/design-system/fiori-design-web, draft-handling | Proprietary; cited, paraphrased | Drafts as save, lock and conflict message |
| FIO-LR | SAP Fiori, List report floorplan and mass editing | sap.com/design-system/fiori-design-web, list-report-floorplan | Proprietary; cited, paraphrased | Partial batch warnings; mass edit options |
| FIO-TEXT | SAP Fiori, UI text guidelines | sap.com/design-system/fiori-design-web, ui-text-guidelines | Proprietary; cited, paraphrased | Create and New; Save and Next; Copy |
| FLAIR | Flair design system, Principles | design.flair.hr/principles | Unverified; cited, paraphrased | Never lose work; optimistic update with rollback |
| GP | Jill Gerhardt-Powals, Cognitive engineering principles (1996), IJHCI 8(2) | doi.org/10.1080/10447319609526147 | Copyright; cited | Automate unwanted workload; fuse data |
| GH-PALETTE | GitHub Docs, Command Palette | docs.github.com | CC BY 4.0 (docs repository); cited | Recent items; palette scope |
| GL-SAVE | GitLab Pajamas, Saving and feedback | design.gitlab.com/patterns/saving-and-feedback | Unverified; cited, paraphrased | Autosave rules; no field autosave for financial data; inline failure with retry |
| GOVUK-BTN | GOV.UK Design System, Button | design-system.service.gov.uk/components/button | OGL v3 (content), MIT (code) | Button wording; Add another; Check answers wording |
| GOVUK-ES | GOV.UK Design System, Error summary | design-system.service.gov.uk/components/error-summary | OGL v3, MIT | Focus to the summary; links to fields |
| GOVUK-VAL | GOV.UK Design System, Recover from validation errors | design-system.service.gov.uk/patterns/validation | OGL v3, MIT | Keep input; accept format variants; validate on submit; error pages |
| HM | Hallmark skill pack `04977e15` (as in audit-ui SOURCES.md) | github.com/Nutlope/hallmark | MIT | Undo over confirm (states); state in the URL (flow) |
| HO-AMT | Home Office design system, Add multiple things | design.homeoffice.gov.uk | OGL v3 | Remember previous choices; add-another loop |
| HTSM | James Bach, Heuristic Test Strategy Model v6.3 | satisfice.com | Copyright Satisfice; free to use, credited | Function, data, operations and time dimensions |
| ISO110 | ISO 9241-110:2020, Interaction principles | iso.org/standard/75258.html | Paid standard; principle names only | Conformity with expectations; task suitability |
| LUX | Jon Yablonski, Laws of UX | lawsofux.com | Copyright; cited | Jakob's law; Postel's law; Doherty threshold |
| MSK-FORM | Maersk Design System, Forms | designsystem.maersk.com/guidelines/forms | Proprietary; cited, paraphrased | Save states; review before commitment; prefill source; dependent fields |
| MWG | modern-web-guidance pack `2b4aa13` (as in audit-ui SOURCES.md) | github.com/GoogleChrome/modern-web-guidance | Apache-2.0 | Enter submit; required-field feedback; single-line overflow |
| NNG-ACCEL | NN/g, Accelerators maximize efficiency | nngroup.com/articles/ui-accelerators | Copyright; cited | Shortcuts for frequent actions |
| NNG-CONF | NN/g, Confirmation dialogs | nngroup.com/articles/confirmation-dialog | Copyright; cited | Eight confirmation guidelines (numbered as in the article) |
| NNG-CW | NN/g, Cognitive walkthroughs; Wharton et al. (1994) | nngroup.com/articles/cognitive-walkthroughs | Copyright; method free to use | The four walkthrough questions |
| NNG-EMPTY | NN/g, Empty states in complex applications | nngroup.com/articles/empty-state-interface-design | Copyright; cited | Status, learning cues, direct pathways |
| NNG-ERR | NN/g, Error-message guidelines | nngroup.com/articles/error-message-guidelines | Copyright; cited | Placement, timing, tone, keep input, likely mistakes |
| NNG-FLEX | NN/g, Flexibility and efficiency of use | nngroup.com/articles/flexibility-efficiency-heuristic | Copyright; cited | Remember parameters across sessions |
| NNG-RT | Jakob Nielsen, Response time limits | nngroup.com/articles/response-times-3-important-limits | Copyright; cited | 0.1 s, 1 s, 10 s |
| NNG-SEV | Jakob Nielsen, Severity ratings | nngroup.com/articles/how-to-rate-the-severity-of-usability-problems | Copyright; cited | Frequency, impact, persistence rubric |
| NNG-TABLE | NN/g, Data tables: four major user tasks | nngroup.com/articles/data-tables | Copyright; cited | Find, compare, edit, act; first column; filters visible |
| NNG-UCF | NN/g, User control and freedom | nngroup.com/articles/user-control-and-freedom | Copyright; cited | Visible Undo |
| OR-BLAF | Oracle BLAF, Table flows | download.oracle.com/tech/blaf/specs | Proprietary; cited | Create Another; Quick Create; add a row inline |
| OR-BTN | Oracle FusionFX, Buttons | oracle.com/webfolder/ux/middleware/richclient | Proprietary; cited | Add (nn) Rows; Save and (xxx) labels |
| OR-PA | Oracle FusionGPS, Page actions | oracle.com/ocom/groups/public | Proprietary; cited | Save and Create Another in a save menu |
| PERSONA | The repo's PERSONAS.yaml | specs/product/PERSONAS.yaml | The repo's own | Device and volume driven defaults |
| PF-BULK | PatternFly, Bulk selection | patternfly.org/patterns/bulk-selection | MIT (repository) | Select none, page, all; count; selection persists |
| PF-EMPTY | PatternFly, Empty state | patternfly.org/components/empty-state/design-guidelines | MIT (repository) | Getting started, no results, required configuration, no access, success |
| PF-FILTER | PatternFly, Filters | patternfly.org/patterns/filters/design-guidelines | MIT (repository) | Filter labels; clear filters |
| POL-IT | Shopify Polaris, Index table | polaris-site-prod-kit.shopify.prod.shopifyapps.com | Custom licence; cited, paraphrased | Paginate above 50; reset on filter change; bulk actions |
| PR-KEYS | Primer, Keyboard shortcuts | primer.style/accessibility/patterns/keyboard-shortcuts | MIT (repository) | Shortcut rules; WCAG 2.1.4 |
| PR-SAVE | Primer, Saving | primer.style/product/ui-patterns/saving | MIT (repository) | Explicit save first; keep data on error; never mix save styles |
| PR-SEARCH | Primer, Search | primer.style/product/scenario-patterns/search | MIT (repository) | Search versus filter; always answer a search |
| RN-FORM | Royal Navy Design System, Forms | design-system.navy.digital.mod.uk/patterns/forms | Unverified, likely OGL; cited | No new data by default (1.9); re-enable and retain on failure (11.4, 11.5) |
| SHN | Ben Shneiderman, Eight golden rules (6th edition) | cs.umd.edu/~ben/goldenrules.html | Copyright; cited | Consistency, feedback, closure, prevention, reversal, memory load |
| THCS | Test Heuristics Cheat Sheet (Hendrickson, Lyndsay, Emery; Ministry of Testing 2022) | ministryoftesting.com/insights/test-heuristics-cheat-sheet | Copyright; cited, paraphrased | Count, CRUD, follow the data, dependencies, interruptions, web tests, data attacks |
| TOG | Bruce Tognazzini, First principles of interaction design (2014) | asktog.com/atc/principles-of-interaction-design | Copyright; cited | Protect work, latency, defaults, anticipation, efficiency |
| WCAG | W3C WCAG 2.2 Recommendation (2024-12-12) | w3.org/TR/WCAG22 | W3C document licence | 2.1.1, 2.1.4, 2.2.1, 3.2.2, 3.3.1 to 3.3.4, 3.3.7, 4.1.3 |
| WEBDEV-INP | web.dev, Interaction to Next Paint | web.dev/articles/inp | CC BY 4.0 (content) | 200 ms good, 500 ms poor |
| WEBDEV-LCP | web.dev, Largest Contentful Paint | web.dev/articles/lcp | CC BY 4.0 (content) | 2.5 s good |
| XRX | Deniese Pierotti, Heuristic evaluation system checklist (Xerox) | STC usability toolkit | Copyright STC; cited | Checklist items by heuristic number |

## What was taken and what was not

| Group | Taken | Not taken, and why |
|---|---|---|
| Methods | The four walkthrough questions; the test heuristics (count, CRUD, follow the data, interruptions, web tests, data attacks); the HTSM dimensions; the severity factors | Whittaker's test tours (overlap with the heuristics); workshop formats (a single agent walks); the original multi-evaluator severity averaging |
| Rule sets | Rules that a walk or a script can check in a business screen | Laws of UX entries without a check (aesthetic-usability, peak-end); HHS chapters on home pages, links and marketing content; Weinschenk and Barker (speech-interface origin); the ISO text (paid; names only) |
| Pattern libraries | Patterns with a clear trigger in walk evidence | Visual specifications, component APIs and sizes (audit-ui and the repo design system own the look); command palettes as a rule (kept as a pattern) |
| Thresholds | Nielsen 0.1, 1 and 10 s; INP 200 and 500 ms; LCP 2.5 s; WCAG 2.2.1 20 s | Field percentiles (a walk measures one session); the Doherty threshold as a separate rule (covered by 1 s and INP) |
| Test data | About 30 strings, one or two per BLNS category, plus own locale and domain values | The full list of over 500 strings; terminal, file-name and IRC categories (no bearing on web forms) |
| Paywalled research | None | Baymard Institute (paywalled) |

## Conflicts resolved

| Topic | Positions | audit-ux |
|---|---|---|
| When to validate | GOV.UK: validate on submit only. NN/g and Maersk: a standalone value can validate when the user leaves the field | NEVER while the user types. Blur or submit follows the repo rule, then the sibling screens (X-ERR-10, X-WORD-2) |
| Autosave or explicit save | Primer and GitLab: explicit save first. Fiori: a draft every 20 s | Explicit save by default. Drafts for long or interrupted work. No field autosave for financial values (X-SAFE-7, X-SAFE-8, XP-SAVE-1) |
| Pagination or infinite scroll | Salesforce: infinite scroll for large tables. Polaris, PatternFly, Carbon: pagination | Business lists paginate or virtualise, and show a count (X-LIST-3, X-LIST-4) |
| Confirm or Undo | NN/g: confirm serious actions. Hallmark: Undo over confirm | Friction by severity, after Cloudscape's three levels (X-DEL-1, X-DEL-2) |
| Prefill | Maersk: prefill long forms. Royal Navy: never prefill new data by default | Prefill what the user gave or chose before; never add data the user did not choose (X-FORM-1, X-FORM-2) |

## Licence notes

- Close adaptation is allowed for GOV.UK and Home Office content (OGL v3), the HHS guidelines (US public domain), Carbon and Cloudscape components (Apache-2.0), PatternFly and Primer (MIT), and BLNS (MIT).
- Every other source is paraphrased and credited, with its key in the table above.
- The BLNS notice MUST travel with `fixtures/test-values.json` and go into NOTICES.md at merge.
