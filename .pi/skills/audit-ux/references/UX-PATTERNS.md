# audit-ux patterns (proposals)

<!-- DRAFT for owner review. Improvement patterns for audit-ux proposals. Source keys resolve in SOURCES.md. -->

A pattern turns walk evidence into an improvement proposal. A proposal NEVER blocks the story. The owner answers each proposal: do now, backlog, or reject.

## Rules for proposing

- Propose a pattern only when its trigger shows in this walk's evidence. NEVER propose from the catalogue alone.
- Check the trigger against the primary persona. A bulk pattern does not fit a persona with five records a month.
- Read the repo decisions log first. NEVER repeat a rejected proposal for the same scope.
- Quantify the gain from the effort counts: actions saved per task, times the persona's task frequency.
- Rank the proposals by impact against effort. The report summary shows the top five; the rest fold below.
- An idea without walk evidence goes under "Ideas without evidence", unranked.
- A repo rule that already demands a pattern turns a missing pattern into a finding, not a proposal.

## Impact and effort

| Impact | Meaning |
|---|---|
| H | The primary persona gains on most visits, or a likely error disappears |
| M | A frequent task gets shorter, or a secondary persona gains often |
| L | A rare task gets shorter |

| Effort | Meaning |
|---|---|
| S | Hours; one component; no data change |
| M | One or two days; several components, or a small API change |
| L | A story of its own; a data model change or a new flow |

The proposal states impact and effort with one line of reasoning each. The owner corrects the estimate when it is wrong.

## Repeated entry (XP-ENTRY)

| ID | Pattern | Propose when the walk shows | Proposal | Effort | Sources |
|---|---|---|---|---|---|
| XP-ENTRY-1 | Save and new | The persona creates the same kind of record several times per session, or the walk returned to an empty form three times | A second action next to Save ("Save and new client") saves, clears the form, keeps the shared context, and puts focus in the first field. The saved record's confirmation stays visible | S | FIO-TEXT (Create and New), OR-PA (Save and Create Another), OR-BLAF (Create Another), GOVUK-BTN (Add another), HO-AMT |
| XP-ENTRY-2 | Copy from an existing record | New records often repeat an existing one: same buyer, same items, same terms | A Copy action on the detail and the list opens a prefilled create form titled "Copy of …". Identifiers, dates and statuses reset | S–M | FIO-TEXT (Copy) |
| XP-ENTRY-3 | Add several rows | A line-item table where the walk added rows one by one | "Add 5 rows", or a new row on Enter in the last cell | S | OR-BTN (Add (nn) Rows), OR-BLAF (Add a Row Inline) |
| XP-ENTRY-4 | Quick create inside a selector | The walk left the form to create a missing related record (a buyer missing from the invoice form) | A "Create new …" option in the select opens a small dialog and returns with the new value selected | M | OR-BLAF (Quick Create), TOG anticipation |
| XP-ENTRY-5 | Remember the last value | Most entries repeat one value: payment method, VAT rate, currency, due days | Prefill from the last entry or the most common value, marked as prefilled and selected on focus | S | WCAG 3.3.7, NNG-FLEX, MSK-FORM, TOG defaults |
| XP-ENTRY-6 | "Same as" copy control | Two groups usually share values: billing and delivery address, buyer and recipient | A checkbox "Same as …" copies values into visible, editable fields. A later edit keeps the box state | S | MSK-FORM |
| XP-ENTRY-7 | Clean pasted values | The walk pasted a formatted value (an IBAN with spaces, a tax number without hyphens, an amount with group spaces) and the form rejected it | Normalise on paste and on blur; show the canonical form | S | GOVUK-VAL, TOG efficiency, LUX Postel |
| XP-ENTRY-8 | Look up from an identifier | An identifier lets the system fetch details: tax number to company name and address, postcode to city | Fetch on blur and fill editable fields; show the source of the values | M | MSK-FORM, NNG-ERR (reduce correction effort) |
| XP-ENTRY-9 | Bulk import | The 0-item state of a list the persona already keeps elsewhere (clients, products) | Import from CSV or a spreadsheet, with a preview, a list of rejected rows and a partial import | L | THCS input method, NNG-EMPTY |
| XP-ENTRY-10 | Dedicated create page with sections | A create flow opens inline under a long list, or a form lists 10 or more fields flat (X-FORM-10, X-FORM-11) | A route of its own, grouped into named sections, with focus in the first field and a way back that warns on unsaved work | M | CS-CREATE, MSK-FORM |

## Bulk work (XP-BULK)

| ID | Pattern | Propose when the walk shows | Proposal | Effort | Sources |
|---|---|---|---|---|---|
| XP-BULK-1 | Batch actions | The persona acts on many records at once (marks paid, exports, sends reminders) and the walk repeated one row action three times or more | Row checkboxes and an action bar with verb-and-noun actions; at most two promoted actions | M | CB-TABLE, POL-IT, NNG-TABLE |
| XP-BULK-2 | Select across pages | Batch actions exist and the list paginates | Select none, this page and all pages, with a selected count that persists after the action | S | PF-BULK |
| XP-BULK-3 | Mass edit | One field changes on many records: category, due date, owner | A dialog per field with "keep current", "clear" and a new value | M–L | FIO-LR |
| XP-BULK-4 | Partial success report | A batch fails on some items | Run on the valid items, list the skipped ones with reasons, keep the failed ones selected for a retry | S–M | FIO-LR, POL-IT |

## Finding things (XP-FIND)

| ID | Pattern | Propose when the walk shows | Proposal | Effort | Sources |
|---|---|---|---|---|---|
| XP-FIND-1 | Search across key fields | The list passes 50 items and the walk looked for a known record by scrolling or paging | One search box over name, identifier and amount, labelled with its scope | S–M | PR-SEARCH, NNG-TABLE |
| XP-FIND-2 | Accent-insensitive search | Records carry accents, and the persona types without them on a phone or a foreign keyboard | "odon" finds "Ödön"; the match is highlighted | S | GOVUK-VAL, LUX Postel |
| XP-FIND-3 | Saved views | The walk set the same filter twice (unpaid this month) | Filters in the URL, plus named saved views | M | CS-PAT (saved filter sets, filter persistence), HM flow |
| XP-FIND-4 | Recent items | The persona returns to the same few records | The 5 to 8 most recent records on the entry screen, or in search before any typing | S–M | CAM-SEARCH, GH-PALETTE |
| XP-FIND-5 | Jump-to palette | Many destinations, and an expert persona who uses the keyboard | Ctrl or ⌘ plus K opens a palette for records and commands; a visible trigger opens it too | L | CAM-SEARCH, GH-PALETTE, PR-SEARCH |
| XP-FIND-6 | Column choice and density | A wide table where the walk scrolled sideways to compare two columns | Hide and reorder columns; a density setting | M | NNG-TABLE, CS-PAT (density) |
| XP-FIND-7 | Totals of the filtered set | A list of amounts where the task needs a sum (unpaid total) | A total row or a summary line for the current filter | S | GP (automate workload, fuse data) |

## Saving and drafts (XP-SAVE)

| ID | Pattern | Propose when the walk shows | Proposal | Effort | Sources |
|---|---|---|---|---|---|
| XP-SAVE-1 | Drafts | A long form, a persona who works interrupted (mobile, on site), or a value fetched mid-task | An automatic draft with a visible state, resumable from the list | M–L | FIO-DRAFT, MSK-FORM, FLAIR |
| XP-SAVE-2 | Inline edit | One field changes often across records (status, due date) and the walk opened full forms for it | Edit in place with an explicit save per field and a changed marker | M | CS-PAT (inline edit) |
| XP-SAVE-3 | Save and next | The persona works through a queue (drafts to check, items to approve) | "Save and next" opens the next record of the current filtered list | S–M | FIO-TEXT (Save and Next) |

## Safety (XP-SAFE)

| ID | Pattern | Propose when the walk shows | Proposal | Effort | Sources |
|---|---|---|---|---|---|
| XP-SAFE-1 | Undo instead of confirm | A confirm guards a routine reversible action | Act at once; offer Undo for 5 to 10 s in a persistent inline control, not inside a toast | S–M | HM states, NNG-CONF 2, GL-SAVE |
| XP-SAFE-2 | Check answers before commit | A legal or financial commitment works, but its review is weak (no summary, no change links) | A summary page with a Change link per section, then one confirm action | M | GOVUK-BTN, MSK-FORM, WCAG 3.3.4 |
| XP-SAFE-3 | Duplicate warning | The walk saved a record identical to an existing one (same tax number) without a warning | Warn before save and link the existing record | S–M | NNG-ERR (likely mistakes), THCS data (uniqueness), XRX 6 |

## Efficiency (XP-FAST)

| ID | Pattern | Propose when the walk shows | Proposal | Effort | Sources |
|---|---|---|---|---|---|
| XP-FAST-1 | Shortcuts for frequent actions | An expert persona repeats one action many times per session | Modifier-based shortcuts, a `?` sheet, and hints in tooltips | M | PR-KEYS, NNG-ACCEL, WCAG 2.1.4 |
| XP-FAST-2 | Optimistic update | A quick toggle (mark paid, approve) waits on the server | Update at once; roll back with a message on failure | M | FLAIR, TOG latency |
| XP-FAST-3 | Fewer steps | The effort counts show a step without a decision: a routine confirm page, a page with one field | Merge the step into the one before it | S–M | BS (minimal actions), GP (automate workload), CS-CREATE |
| XP-FAST-4 | Prefetch the next screen | A predictable next screen loads slowly (detail after list) | Prefetch on hover, on focus or when idle | M | TOG latency |

## Guidance (XP-GUIDE)

| ID | Pattern | Propose when the walk shows | Proposal | Effort | Sources |
|---|---|---|---|---|---|
| XP-GUIDE-1 | Empty state as a start | The 0-item state passes X-LIST-1 but explains nothing about the benefit | Say what goes here and why it helps; one action; an import or a sample when they exist | S | NNG-EMPTY, PF-EMPTY |
| XP-GUIDE-2 | Setup checklist | A fresh account cannot use the screen until setup finishes | An inline checklist with links and progress | M | PF-EMPTY (required configuration), NNG-EMPTY |
| XP-GUIDE-3 | Help at the decision point | A walkthrough question failed at a field the persona does not know (VAT code, delivery date) | A short help text or popover at the field, linked to the glossary | S | NNG-EMPTY (learning cues), XRX 10 |
| XP-GUIDE-4 | Next step after success | After a save, the walk navigated by hand to the obvious next task (send after issue) | The success state offers the next actions | S | SHN 4, PF-EMPTY (success) |
