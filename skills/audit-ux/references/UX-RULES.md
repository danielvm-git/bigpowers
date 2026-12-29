# audit-ux rules (findings)

<!-- DRAFT for owner review. Checkable behaviour rules for audit-ux. Source keys resolve in SOURCES.md. -->

Each rule is a pass condition. A walk step or a machine pass that breaks a rule becomes a finding. The finding cites the rule ID, the step, the persona and the evidence.

audit-ux judges behaviour across steps, data volumes, roles, states and failures. audit-ui judges the look and the markup of one rendered screen. Each rule lives in one skill only. The boundary table at the end names the audit-ui rules that sit next to these.

## Priorities

| Priority | Meaning |
|---|---|
| P0 broken | Data lost, wrong or duplicated; a dead end; a crash; a false success; the task cannot finish; a WCAG A or AA failure inside the flow |
| P1 major or inconsistent | The task finishes, with real friction or confusion; behaviour differs from sibling screens or from repo rules |
| P2 polish | A small cost that users notice and work around |

Each rule carries a default priority. Adjust it with the rubric below (NNG-SEV). State the reason in the finding.

| Factor | Raise one level when | Lower one level when |
|---|---|---|
| Frequency | The primary persona meets it on most visits | Only a rare path reaches it |
| Impact | The user cannot recover alone | One obvious action recovers |
| Persistence | It costs effort on every visit | Users learn it once |

Two floors hold under any adjustment:

- A WCAG-backed P0 stays P0. Repo rules NEVER lower it.
- Data loss, wrong data and duplicates stay P0.

Repo rules win in every other case. The design system, CONVENTIONS and the decisions log can raise or lower a rule. The finding MUST name the repo source of the change.

## How to read the tables

- **Seen by** names the agent walk or the machine pass that observes the rule. WALK-METHOD.md defines each pass.
- `walk` means the agent judges the rule during its own steps. Every other name is a machine pass. The agent triages its anomalies.
- **Sources** uses the short keys from SOURCES.md.

## Never lose work (X-SAFE)

| ID | Rule (pass condition) | Seen by | Default | Sources |
|---|---|---|---|---|
| X-SAFE-1 | A failed submit keeps every entered value: text, selects, radios, checkboxes and uploads | fuzz, fault | P0 | PR-SAVE, RN-FORM 11.5, GOVUK-VAL, SHN 5 |
| X-SAFE-2 | A validation error on one field leaves every other field as the user filled it | fuzz | P0 | NNG-ERR, SHN 5 |
| X-SAFE-3 | Leaving a changed form warns first: link, breadcrumb, Cancel, Back, tab close or reload. An untouched or saved form leaves without a warning | flow | P1; P0 when the form takes over a minute to fill | CS-UNSAVED, GL-SAVE, MSK-FORM |
| X-SAFE-4 | Back to an earlier step of a multi-step flow, browser Back included, keeps the entered values | flow | P1 | MSK-FORM |
| X-SAFE-5 | A session that expires mid-task warns first and allows extending (20 s or more to respond), or returns the user to the task with values kept after sign-in | flow | P0 | WCAG 2.2.1, TOG work |
| X-SAFE-6 | Two tabs edit one record: the later save never overwrites the earlier one silently, and a conflict message says what changed | flow | P1 | FIO-DRAFT, THCS multi-user |
| X-SAFE-7 | Autosave shows its state (saving, saved with a time, not saved, failed with retry). One form never mixes autosave and explicit save | walk | P1 | PR-SAVE, GL-SAVE, MSK-FORM |
| X-SAFE-8 | Financial, legal and security values never autosave field by field | walk | P1 | GL-SAVE |
| X-SAFE-9 | An answer change that hides dependent fields warns before it clears their values | walk | P2 | MSK-FORM |

## Act once (X-ONCE)

| ID | Rule (pass condition) | Seen by | Default | Sources |
|---|---|---|---|---|
| X-ONCE-1 | A double click or a double Enter on submit creates one record | flow | P0 | TOG latency, THCS flood |
| X-ONCE-2 | Refresh or Back after a successful submit never submits again | flow | P0 | THCS web |
| X-ONCE-3 | A retry after a failed submit creates exactly one record | fault | P0 | GL-SAVE, POL-IT |
| X-ONCE-4 | The submit control shows a busy state while the request runs and ignores a second press | flow, walk | P1 | TOG latency |

## Errors and recovery (X-ERR)

| ID | Rule (pass condition) | Seen by | Default | Sources |
|---|---|---|---|---|
| X-ERR-1 | Every failure shows visible feedback within 1 s; no silent failure | fault, fuzz | P0 | NNG-RT, NNG-ERR |
| X-ERR-2 | No endless spinner: loading ends within 10 s, or shows progress and a cancel | fault, slow | P0 | NNG-RT |
| X-ERR-3 | No false success after a failure: no success message, no success page, no new row in the list | fault | P0 | CB-NOTIF, NNG-ERR |
| X-ERR-4 | The submit control works again after a failure | fault | P0 | RN-FORM 11.4 |
| X-ERR-5 | No raw technical text on screen: status codes, stack traces, JSON, bare error codes, `undefined`, `null`, `NaN`, `[object Object]`, `Invalid Date` | fault, odd, crawl | P1 | NNG-ERR, XRX 5 |
| X-ERR-6 | An input error names the field and describes the problem in text, next to the field | fuzz, walk | P0 | WCAG 3.3.1, GOVUK-VAL, NNG-ERR |
| X-ERR-7 | When the fix is known, the message states it ("Enter the tax number as 12345678-1-12") | walk | P0 | WCAG 3.3.3, NNG-ERR |
| X-ERR-8 | After a failed submit, focus moves to an error summary or to the first invalid field | fuzz, kbd | P1 | GOVUK-ES, GOVUK-VAL |
| X-ERR-9 | Errors and results reach assistive technology without a focus move (`role="alert"`, `role="status"` or a live region) | fault, fuzz | P0 | WCAG 4.1.3 |
| X-ERR-10 | Errors appear after the user leaves the field or submits, never while the user still types | walk | P2 | NNG-ERR, GOVUK-VAL, MSK-FORM |
| X-ERR-11 | An error clears as soon as the value turns valid | fuzz | P2 | MSK-FORM |
| X-ERR-12 | Messages use the interface language, blame nobody, and avoid words like "invalid" or "illegal" | walk, words | P2 | NNG-ERR |
| X-ERR-13 | A temporary failure (timeout, 503, offline) offers a retry. A permanent one (403, 404, 409) says what to do instead | fault, walk | P1 | NNG-ERR, CS-LOAD, GL-SAVE |
| X-ERR-14 | An expired sign-in (401) leads to sign-in and back to the same place, never to a generic error | fault | P1 | WCAG 2.2.1, THCS web |
| X-ERR-15 | Harmless format variants pass: spaces, hyphens, letter case, and spaces pasted around a value | fuzz | P1 | GOVUK-VAL, TOG efficiency, LUX Postel |
| X-ERR-16 | No input value makes the server fail or the page throw; bad input gets a validation answer | fuzz | P0 | THCS data, GOVUK-VAL |

## Destructive and committing actions (X-DEL)

These extend audit-ui U-CTL-13, which checks that a confirm or an Undo exists. Here the walk judges the level and the wording.

| ID | Rule (pass condition) | Seen by | Default | Sources |
|---|---|---|---|---|
| X-DEL-1 | Friction matches severity: one click for low-risk items that are easy to recreate, a confirm for costly ones, typed confirmation for irreversible or cascading ones | walk | P1 | CS-DEL, NNG-CONF 7 |
| X-DEL-2 | A reversible routine action runs at once and offers Undo; it carries no confirm | walk | P2 | HM states, NNG-CONF 2, NNG-UCF |
| X-DEL-3 | A confirm names the object and the consequence. Its buttons name the action ("Delete invoice", "Keep invoice"), never Yes and No | walk | P1 | NNG-CONF 3-4, CS-DEL |
| X-DEL-4 | The destructive button is never the default and never the Enter target | kbd | P1 | NNG-CONF 6 |
| X-DEL-5 | A legal or financial commitment (issue, send to an authority, pay) is reversible, checked, or reviewed and confirmed before it turns final | walk | P0 | WCAG 3.3.4, MSK-FORM, GOVUK-BTN |
| X-DEL-6 | Deleting a record that others depend on (a client with invoices) explains the block or the cascade before it acts | walk, recipe | P1 | THCS dependencies, CS-DEL |

## Lists and tables at volume (X-LIST)

These complement audit-ui U-CTL-1, which checks that loading, empty and error states exist. Here the passes use real data at 0, 3 and 300 items.

| ID | Rule (pass condition) | Seen by | Default | Sources |
|---|---|---|---|---|
| X-LIST-1 | At 0 items the region says what will appear and offers one action to add it; never a blank region | volume | P1 | NNG-EMPTY, CS-EMPTY, PF-EMPTY |
| X-LIST-2 | A search or filter with no match shows a no-results state with a clear-filter action, distinct from the first-use state | volume, walk | P1 | CS-EMPTY, PF-EMPTY, PR-SEARCH |
| X-LIST-3 | A list above 50 items paginates or virtualises; 300 rows never render at once | volume | P1 | POL-IT, CB-TABLE |
| X-LIST-4 | The list shows its total ("1–50 of 300") | volume | P2 | PF-BULK, CS-EMPTY, POL-IT |
| X-LIST-5 | Sort order holds across pages and follows the locale: locale collation for text, numeric order for numbers, date order for dates | volume, collate | P1 | THCS sorting, CLDR |
| X-LIST-6 | A change of filter, search or sort returns to page 1 | volume | P2 | POL-IT |
| X-LIST-7 | At 300 items, sort, filter and page change finish within 1 s | volume, slow | P1 | NNG-RT |
| X-LIST-8 | The first column holds a readable identifier; related columns sit together | walk | P2 | NNG-TABLE |
| X-LIST-9 | Bulk selection shows the selected count, offers this page and all pages, and keeps the selection after an action | walk | P2 | PF-BULK |
| X-LIST-10 | A batch action that skips some selected items says how many and why before it runs | walk | P1 | FIO-LR |
| X-LIST-11 | Long values truncate with a way to read the full text; they never break the row | odd, volume | P2 | MWG overflow |
| X-LIST-12 | An empty value shows one consistent placeholder (for example "–"), never a blank, `null` or `undefined` | odd | P2 | CS-EMPTY |

## Search and filter (X-FIND)

| ID | Rule (pass condition) | Seen by | Default | Sources |
|---|---|---|---|---|
| X-FIND-1 | A search always answers: results, or a message that names the query and gives a next step | walk, fuzz | P1 | PR-SEARCH, CAM-SEARCH |
| X-FIND-2 | Active filters are visible, removable one by one, and clearable at once | walk | P2 | PF-FILTER, POL-IT, NNG-TABLE |
| X-FIND-3 | A search for `%` or `_` matches those characters, not every record | fuzz | P1 | BLNS |

## Navigation and state (X-NAV)

| ID | Rule (pass condition) | Seen by | Default | Sources |
|---|---|---|---|---|
| X-NAV-1 | Filter, sort, page and tab live in the URL; reload and a shared link restore them | flow | P2 | HM flow, CS-PAT |
| X-NAV-2 | Every screen offers a way forward and a way back, after success, error and empty states too | crawl, walk | P1 | SHN 4, XRX 1.9 |
| X-NAV-3 | After a save the user lands on a useful place (the record, or the list with it marked) and sees a confirmation | walk | P1 | SHN 3-4, XRX 1.9 |
| X-NAV-4 | An unknown or deleted ID in the URL shows a not-found page with a way out, never a server error | crawl | P1 | GOVUK-VAL, THCS web |
| X-NAV-5 | A URL outside the user's rights shows a no-access page that says why, never a blank page or a raw 403 | role | P1 | PF-EMPTY, GOVUK-VAL |
| X-NAV-6 | A bookmark opened while signed out leads to sign-in, then to the bookmarked page | flow | P2 | THCS web |
| X-NAV-7 | Changing a control never moves the user to another page or context without warning | walk | P0 | WCAG 3.2.2 |
| X-NAV-8 | Every link on the new screens leads to a working page: no 4xx or 5xx answer, no page error | crawl | P1 | THCS web, SHN 4 |

## Forms and input (X-FORM)

audit-ui U-CTL-12 covers field markup. These rules cover field behaviour.

| ID | Rule (pass condition) | Seen by | Default | Sources |
|---|---|---|---|---|
| X-FORM-1 | Information the user already gave in this process is prefilled or selectable, never typed again | walk, effort | P0 | WCAG 3.3.7, SHN 8 |
| X-FORM-2 | A default suits most users or stays empty. A default never adds data the user did not choose (consent, a paid option) | walk | P1 | TOG defaults, ATL-FORM, RN-FORM 1.9 |
| X-FORM-3 | A prefilled value with legal or financial weight shows where it came from | walk | P2 | MSK-FORM |
| X-FORM-4 | Enter submits a single-line form. Esc closes a dialog without saving and keeps the page under it intact | kbd | P1 | MWG enter |
| X-FORM-5 | Required fields are marked before the first submit, not only in the error | walk | P1 | WCAG 3.3.2, MWG required |
| X-FORM-6 | Numbers, money and dates accept and show the locale format (hu: `1 234 567,89`, `2026. 12. 28.`); a decimal comma never turns into a thousands separator | fuzz | P0 | GOVUK-VAL, THCS data, CLDR |
| X-FORM-7 | A saved value reads back unchanged on the detail, list, search and export screens | fuzz, odd | P0 when changed silently | THCS follow, HTSM data |
| X-FORM-8 | A field states or enforces its length limit; save never cuts an over-long value silently | fuzz | P1 | THCS data, XRX 6.2 |
| X-FORM-9 | A disabled action says why, or stays hidden. A read-only role never meets an edit control that fails after the click | role, state | P1 | CS-PAT, MSK-FORM |
| X-FORM-10 | The create flow matches the field count and the context: a dialog for 1 to 2 fields, a dedicated page for 3 to 15, steps for more. A many-field create never opens inline under a list or table | walk | P1 | CS-CREATE |
| X-FORM-11 | A form with more than 8 fields is grouped into named sections (a heading or a fieldset with a legend). A flat list of 10 or more fields is a finding | walk | P1 | MSK-FORM, GOVUK-BTN |
| X-FORM-12 | Focus moves with the form: opening moves focus to the first field and brings it into view; closing returns focus to the control that opened it | walk, kbd | P1 | WCAG 2.4.3, MWG |
| X-FORM-13 | Dependent fields stay hidden until their parent selection asks for them (parcel delivery reveals the address, pickup reveals the store). Switching hides them again; required markers apply only while visible, and a hidden field never blocks submit | walk | P1; P0 when a hidden field blocks submit | MSK-FORM, CS-PAT |

## Feedback and status (X-FB)

| ID | Rule (pass condition) | Seen by | Default | Sources |
|---|---|---|---|---|
| X-FB-1 | Every press shows a response within 0.1 s, and a result within 1 s or a busy signal | walk, slow | P1 | NNG-RT, TOG latency |
| X-FB-2 | A save confirms itself where the user looks; a change already visible on screen needs no toast | walk | P2 | GL-SAVE |
| X-FB-3 | A loading region holds its place (skeleton or spinner); a refresh keeps old data visible and shows the refresh time | volume, slow | P2 | CS-LOAD, CB-LOAD |
| X-FB-4 | An operation over 10 s shows progress and offers cancel | slow | P1 | NNG-RT |
| X-FB-5 | A background state tells the truth: a queued item says queued, not done (for example a NAV submission) | walk, state | P0 when it claims success | CB-NOTIF, SHN 3 |

## Roles, states and prerequisites (X-ROLE)

| ID | Rule (pass condition) | Seen by | Default | Sources |
|---|---|---|---|---|
| X-ROLE-1 | Each role sees only the actions it can complete | role | P1 | CAM-SEARCH, PF-EMPTY |
| X-ROLE-2 | Each record state offers only its valid actions; an unavailable action says why | state | P1 | HTSM function, THCS state |
| X-ROLE-3 | On a fresh account or with a missing prerequisite, the screen says what to set up and links to it | state | P1 | PF-EMPTY, NNG-EMPTY |

## Keyboard and mobile completion (X-KEY)

audit-ui U-FOC-4 covers single controls that need hover or a pointer. These rules cover finishing the whole task.

| ID | Rule (pass condition) | Seen by | Default | Sources |
|---|---|---|---|---|
| X-KEY-1 | The happy path finishes with the keyboard alone | kbd | P0 | WCAG 2.1.1 |
| X-KEY-2 | The happy path finishes at 375 px with touch | mobile | P1; P0 when the primary persona works on mobile | PERSONA, WCAG 1.4.10 |
| X-KEY-3 | A shortcut never replaces a visible control. A single-key shortcut can be switched off, or works only inside its component | kbd, walk | P0 | WCAG 2.1.4, PR-KEYS |

## Wording and consistency (X-WORD)

| ID | Rule (pass condition) | Seen by | Default | Sources |
|---|---|---|---|---|
| X-WORD-1 | Labels, buttons and messages use glossary terms; one thing keeps one name across screens | words | P1 | SHN 1, XRX 2, ISO110 |
| X-WORD-2 | The same action behaves as on sibling screens: save, cancel, delete, errors and empty states | sibling | P1 | LUX Jakob, SHN 1, ISO110 |
| X-WORD-3 | A button names its action and object ("Save invoice"), never a bare "OK" or "Submit" | walk | P2 | GOVUK-BTN, OR-BTN, FIO-TEXT |
| X-WORD-4 | One screen keeps one language, server messages included | words, fault | P1 | XRX 2, ISO110 |

## Speed and hidden failures (X-SPEED)

| ID | Rule (pass condition) | Seen by | Default | Sources |
|---|---|---|---|---|
| X-SPEED-1 | A new screen shows its main content within 2.5 s on the slow profile | slow | P2 | WEBDEV-LCP |
| X-SPEED-2 | Interaction feedback stays within 200 ms | volume, slow | P2; P1 above 500 ms | WEBDEV-INP |
| X-SPEED-3 | The server log stays free of errors and exceptions during the walk, even when the screen looks fine | log | P1; P0 when data is affected | THCS touchpoints |
| X-SPEED-4 | No happy-path request takes over 1 s at 300 items | log, volume | P2 | NNG-RT |

## Boundary with audit-ui

| audit-ui rule | audit-ux rules | The split |
|---|---|---|
| U-CTL-1 a data region lacks a state | X-LIST-1, X-LIST-2, X-FB-3 | audit-ui checks that the states exist; audit-ux checks them with real data |
| U-CTL-11 a toast carries the only result | none | audit-ui only |
| U-CTL-12 identifier field markup | X-FORM-6, X-FORM-7, X-FORM-8 | markup against behaviour |
| U-CTL-13 confirm or Undo missing | X-DEL-1 to X-DEL-5 | presence against level and wording |
| U-FOC-4 hover-only or pointer-only control | X-KEY-1 | one control against the whole task |
| U-HON-4 page or console error on load | X-SPEED-3, X-ERR-1 to X-ERR-5 | one load against every step and the server log |
