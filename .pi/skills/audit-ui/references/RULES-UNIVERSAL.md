# audit-ui — Universal rules

Rules for every surface: product screens, marketing pages, e-mail, internal tools.
Marketing surfaces also load [RULES-MARKETING.md](RULES-MARKETING.md).
Provenance per rule: [SOURCES.md](SOURCES.md). Written for bigpowers (FORK-014).

## How to read a row

| Column | Meaning |
|---|---|
| ID | Stable rule ID. `scan-diff.sh` and `probe-ui.mjs` emit these IDs; the report cites them. |
| Check | **C** code (`scan-diff.sh`, or reading the diff), **R** rendered (`probe-ui.mjs`), **S** screenshot review. A star marks the rows a script decides mechanically. |
| P | Default finding priority. **P0** a user cannot see, reach, read or operate something. **P1** the change breaks the design library or the house style. **P2** polish. |
| Source | H = Hallmark gate, A = anti-slop-frontend rule, M = modern-web-guidance guide, W = WCAG 2.2 criterion. |

A repo raises a priority in `ui-review.yaml` (`priority_overrides`). A repo never lowers a P0 that cites a W criterion.
A repo design-library rule outranks every row here when the two conflict, except the W rows.

## VIS — visible and reachable

| ID | Rule | Check | P | Source |
|---|---|---|---|---|
| U-VIS-1 | Text painted under another element (sticky and fixed chrome excused; a transparent stretched-link overlay excused) | R* | P0 | H73 |
| U-VIS-2 | A control covered by another element at its centre | R* | P0 | H73, W2.5.8 |
| U-VIS-3 | Content hidden at rest: over 30% of the text waits for a script to become visible | R* | P0 | H62 |
| U-VIS-4 | An image with no source or one that fails to load | R* | P0 | H76 |
| U-VIS-5 | Horizontal overflow: the page scrolls sideways, or an element runs past the viewport edge where only html/body clip it; `100vw` widths | R*, C* | P0 (R), P1 (C) | H34, M form-factor-adaptation, W1.4.10 |
| U-VIS-6 | A menu, popover or dropdown cut off by the viewport or by an `overflow: hidden` ancestor | S | P0 when content is unreachable | H interaction-and-states, M viewport-aware-dropdowns |
| U-VIS-7 | A sticky header covers the focused element or an anchor target | S | P1 | M state-aware-sticky-headers, W2.4.11 |

## FIT — text fits its box

| ID | Rule | Check | P | Source |
|---|---|---|---|---|
| U-FIT-1 | Text cut off (ellipsis, clip or line clamp) with no title, tooltip or other way to read it | R* | P0 with digits (amounts, IDs), else P1 | M single-line-overflow |
| U-FIT-2 | A heading truncated | R* | P1 | M form-factor-adaptation |
| U-FIT-3 | A button label or primary nav link wraps | R* | P1 | H49a |
| U-FIT-4 | A footer link, tab or breadcrumb wraps | R* | P2 | H49b |
| U-FIT-5 | Content breaks under WCAG text spacing (fixed heights on text containers) | R* (`--text-spacing`) | P0 | W1.4.12, W1.4.4, M typography |
| U-FIT-6 | A text block squeezed into a sliver (narrower than about 16 characters over 4+ lines) | R* | P2 | H F17 |
| U-FIT-7 | One word alone on a paragraph's last line, or a heading ending on a stub, at 375 or 1280 | S | P2 | H F26, M typography |
| U-FIT-8 | Running prose wider than about 75 characters or narrower than 45 | S | P2 | H25, M typography |

## TXT — type

| ID | Rule | Check | P | Source |
|---|---|---|---|---|
| U-TXT-1 | Running text under 12px, any functional text under 11px | R* | P1 | H75 |
| U-TXT-2 | Labels, table heads or chips in tracked capitals (uppercase at 15px or under, or letter-spacing past 0.03em) | C, S | P2 | H67 |
| U-TXT-3 | A heading level skipped, or not exactly one h1 | R* | P2 | H F21, M accessibility |
| U-TXT-4 | Figures that compare without tabular numerals; money not right-aligned in a table | S, C | P2 | H F6 |
| U-TXT-5 | A font size in px (ignores the user's text size) | C* | P2 | M respect-os-text-scale |

## SPC — spacing and alignment

| ID | Rule | Check | P | Source |
|---|---|---|---|---|
| U-SPC-1 | A raw padding, margin or gap length where the repo has a spacing scale or token | C | P1 | H24a |
| U-SPC-2 | Uneven gaps inside one group of same-kind siblings (rows, cards, fields), more than 2px apart | R* | P2 | H F15 (adapted) |
| U-SPC-3 | Left edges of one column of same-kind siblings miss each other by 1 to 3px | R* | P2 | new |
| U-SPC-4 | A crowded heading: less space above it than 0.75 of the space below | R* | P2 | H71 |
| U-SPC-5 | A cramped box: text closer than max(8px, 0.5em) to the sides of a filled or framed box | R* | P1 | H72 |
| U-SPC-6 | A flex row of unequal heights left unaligned | S | P2 | H F12 |
| U-SPC-7 | A helper or error line with no reserved height, so the form jumps when an error appears | C, S | P2 | H F14 |

## CLR — colour and contrast

| ID | Rule | Check | P | Source |
|---|---|---|---|---|
| U-CLR-1 | Text under 4.5:1 (3:1 for 24px, or 18.66px bold) against the colour painted behind it | R* | P0 | W1.4.3, H40 |
| U-CLR-2 | A field boundary (its border, its fill, or a wrapper that hugs it) under 3:1 | R* | P0 | W1.4.11, H40 |
| U-CLR-3 | A raw colour literal on an added line outside the token files | C* | P1 | A T1, H48 |
| U-CLR-4 | A framework stock palette class (`slate-500`, `indigo-600`) where tokens exist | C* | P1 | H74 |
| U-CLR-5 | Colour is the only signal of a status or state | S | P1 | W1.4.1 |
| U-CLR-6 | More than one accent, or the accent used as decoration | S | P2 | A A1, H23 |
| U-CLR-7 | A selected or current state shown by a fill alone (lost in forced colours) | S (`--forced-colors` shot) | P1 | M tabs, M color |
| U-CLR-8 | The change breaks in the other theme (contrast, an unthemed surface, a `color-scheme` mismatch) | R* (`--themes`) | P0 contrast, else P1 | A T3, M dark-mode |

## CTL — controls and states

| ID | Rule | Check | P | Source |
|---|---|---|---|---|
| U-CTL-1 | A region that loads data lacks its loading, empty or error state | S, C | P1 | H flow App screens, A A6 |
| U-CTL-2 | More than one filled primary button on a screen (a dialog counts as its own screen) | S | P1 | H F4 |
| U-CTL-3 | Input and adjacent button heights differ; border width shifts between states; focus drawn with the border | C, S | P1 | H39a |
| U-CTL-4 | Disabled shown by opacity alone (no `disabled` or `aria-disabled`, no cursor change) | C | P1 | H39a |
| U-CTL-5 | A control without `:active` or `:disabled` styling | C | P2 | H26b |
| U-CTL-6 | A placeholder is a field's only label | R* | P1 | A A6, M forms, W3.3.2 |
| U-CTL-7 | A target under 24x24px whose 24px circle touches another target (inline links excused) | R* | P0 | W2.5.8, M accessibility |
| U-CTL-8 | Controls under 44px at touch widths (one summary row, links excluded) | R* | P2 | H interaction-and-states |
| U-CTL-9 | A control with no accessible name (an icon-only button, a focusable image with empty alt) | R* | P0 | W4.1.2, M form-factor-adaptation |
| U-CTL-10 | A success message with no request behind it | S, C | P0 | H70 |
| U-CTL-11 | A toast is the only carrier of a result, or a toast shows over an open modal | S, C | P1 | M persistent-toast-notifications |
| U-CTL-12 | An identifier or amount field: `type="number"`, spellcheck on, no `inputmode` or `autocomplete` | C* | P2 | M forms |
| U-CTL-13 | An irreversible action without a confirm step, or a reversible one without Undo | S | P1 | H interaction-and-states |

## FOC — focus and keyboard

| ID | Rule | Check | P | Source |
|---|---|---|---|---|
| U-FOC-1 | A keyboard stop shows no visible change, or its outline is the only change and under 3:1 | R* (focus walk) | P0 | W2.4.7, W1.4.11, H26a |
| U-FOC-2 | An outline removed with no `:focus-visible` replacement, or focus drawn with box-shadow and no outline | C*, R* | P1 | M accessibility, M color |
| U-FOC-3 | A focus ring that animates in | C | P2 | H15 |
| U-FOC-4 | An action reachable only by hover or pointer; a menu without click, keyboard or Esc | S | P0 | M natural-interactions, W2.1.1, W1.4.13 |
| U-FOC-5 | `role="menu"` without the menu keyboard (arrows, Home, End, Esc, focus back to the trigger) | C | P1 | M menu |
| U-FOC-6 | A positive tabindex; a horizontal scroller that is unnamed or not focusable | C*, S | P1 | M accessibility, M natural-interactions |
| U-FOC-7 | A keyboard-reachable control inside `aria-hidden` | R* | P0 | M html, W4.1.2 |

## MOT — motion

| ID | Rule | Check | P | Source |
|---|---|---|---|---|
| U-MOT-1 | `transition: all`, or a transition on width, height, top or left | C* | P2 | H10a, A A8 |
| U-MOT-2 | Motion with no `prefers-reduced-motion` fallback | C | P1 | H27, M motion |
| U-MOT-3 | Reduced motion done as one global `*` reset (removes colour and opacity feedback too) | C | P2 | M motion |
| U-MOT-4 | Auto-rotating or looping content with no pause on hover and focus | S, C | P0 | H18, W2.2.2 |

## STR — structure and components

| ID | Rule | Check | P | Source |
|---|---|---|---|---|
| U-STR-1 | A card inside a card | S | P1 | H4 |
| U-STR-2 | A one-off component where the repo library has one (a raw button, an ad hoc dialog) | C | P1 | repo library |
| U-STR-3 | A z-index outside the repo's layer scale | C* | P1 | A A8 |
| U-STR-4 | Two `top: 0` sticky elements in one scroll container | R* | P1 | H56 |
| U-STR-5 | A table without a name or `th scope`; `aria-sort` on unsorted heads; a phone view that drops the row's name or action column | C, S | P1 | M accessibility, H F25 |
| U-STR-6 | Content shown at desktop and missing at 375 (about 40 words or more, navigation aside) | S | P1 | H F25 |
| U-STR-7 | Icons from two families; an emoji as an icon; a hand-drawn inline path outside the icon module | C, S | P1 | H30a, H30b, A A5 |
| U-STR-8 | A decorative svg or canvas without `aria-hidden` or a label | C | P2 | H33 |
| U-STR-9 | An image grid track on bare `1fr`; a flex child that holds text without `min-width: 0` | C | P2 | H50 |

## HON — honest content

| ID | Rule | Check | P | Source |
|---|---|---|---|---|
| U-HON-1 | An invented metric, testimonial, logo or count | S, C | P0 | H46a |
| U-HON-2 | Placeholder sample data in shipped UI (Jane Doe, Acme, Lorem ipsum, 99.99%) | C* | P1 | A A4, H19 |
| U-HON-3 | A drawn browser bar, or a fake product screen built from styled divs where the real one exists | S, C | P1 | H47a, H47c, H84, A A5 |
| U-HON-4 | An uncaught page error (P0) or a console error (P1) during load | R* | P0, P1 | ebilling probe practice |

## CON — consistency with the house

| ID | Rule | Check | P | Source |
|---|---|---|---|---|
| U-CON-1 | A component's style differs from the clear majority on sibling pages of the same profile | R* (`--sample`) | P1 | tier 2 of the source order |
| U-CON-2 | The screen differs from the story's mockup without a recorded reason | S | P1 | repo mockups |
| U-CON-3 | Two labels for one intent (Sign up and Get started) | S, C | P2 | A B4 |

## KEEP — what a fix round must not drop

| ID | Rule | Check | P | Source |
|---|---|---|---|---|
| U-KEEP-1 | A link, form, field or `data-testid` present before the fix round is gone after it | R* (`--compare`) | P0 | A anti-slop-redesign, H redesign.md |
| U-KEEP-2 | A heading or button label changed by the fix round without an accepted finding naming it | R* (`--compare`) | P1 | A anti-slop-redesign |
