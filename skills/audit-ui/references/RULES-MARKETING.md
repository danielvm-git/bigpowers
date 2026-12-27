# audit-ui — Marketing rules

Load this file only for a surface whose Design Read profile is `marketing` (a landing page,
a pricing page, a public about or docs-home page). Product screens never get these rules:
they fight dense, correct UI. The universal rules still apply in full.
Columns and priorities as in [RULES-UNIVERSAL.md](RULES-UNIVERSAL.md); provenance in
[SOURCES.md](SOURCES.md). Written for bigpowers (FORK-014).

Every row here is judged from the screenshots (check **S**) unless marked otherwise.
Most rows are P2: they name what reads as generated, not what is broken.

## HERO — the first screen

| ID | Rule | Check | P | Source |
|---|---|---|---|---|
| M-HERO-1 | Headline, lede, primary action and the visual's focal point are not all visible at 1280x800 without scrolling | S | P1 | H44b, A B1 |
| M-HERO-2 | The primary action is below the fold at 1440x900 or at 1024x768 | S | P1 | A B7 |
| M-HERO-3 | A hero sized in `vh` (jumps with the mobile address bar; use `dvh` or `svh`) | C | P1 | H6a |
| M-HERO-4 | Headline over 2 lines, lede over 20 words, or more than 4 text elements before the actions | S | P2 | A B1, H58 |
| M-HERO-5 | Title, lede, action and mark all on one centred axis, with no stated reason | S | P2 | H6b |

## NAV — navigation and calls to action

| ID | Rule | Check | P | Source |
|---|---|---|---|---|
| M-NAV-1 | The nav wraps onto two lines at 1024px or wider, or grows past 80px tall | S | P2 | A B7, H craft § 9 |
| M-NAV-2 | The nav carries more items than real destinations (a mega menu over five pages) | S | P2 | H42 |
| M-NAV-3 | A stock second action beside the primary (*Learn more*, *Get started*, *Book a demo*) | S, C | P2 | H19 |
| M-NAV-4 | The page ends on an e-mail sign-up when a mailing list is not the page's job | S | P2 | H85 |

## COPY — words on the page

| ID | Rule | Check | P | Source |
|---|---|---|---|---|
| M-COPY-1 | An eyebrow: a short inert label above a heading that only announces it | S | P2 | H54, A B2 |
| M-COPY-2 | Buzzwords and filler openers (*seamless*, *elevate*, *unlock*, *In today's landscape*) | S, C | P2 | H19, A A4 |
| M-COPY-3 | Template punctuation: middle-dot strings, an arrow glued to a label, decorative status dots | S, C | P2 | H63, A B5 |
| M-COPY-4 | More than about 80 words in one 900px window at 1440 | S | P2 | H58 |
| M-COPY-5 | One fact (a price, a date, a count) printed in four or more sections | S | P2 | H69 |
| M-COPY-6 | Decoration text: scroll cues, a version or BETA pill, a locale or weather strip | S | P2 | H66, A B5 |

## LAYOUT — the page as a whole

| ID | Rule | Check | P | Source |
|---|---|---|---|---|
| M-LAY-1 | The template page: hero, three equal feature cards, call to action, footer | S | P2 | H8, H3, A B3 |
| M-LAY-2 | More than two image-and-text splits in a row, or one layout family used twice | S | P2 | A B3 |
| M-LAY-3 | Section gaps under 120px at 1440, or every gap the same | S | P2 | H59 |
| M-LAY-4 | At 1920 the container has no max-width, or a grid gains columns | S | P1 | H44d |
| M-LAY-5 | A thin section (a head and a line adrift) or a dead band of 160px or more under the hero | S | P2 | H77, H79 |
| M-LAY-6 | One item alone on a grid's last row under a fuller row | S | P2 | H F20 |

## IMG — pictures

| ID | Rule | Check | P | Source |
|---|---|---|---|---|
| M-IMG-1 | A drawn illustration or an empty coloured block where a photograph or the product belongs | S | P2 | H80, H81 |
| M-IMG-2 | Photographs cover more than about a third of the page below the hero | S | P2 | H83 |
| M-IMG-3 | The generated palette: a purple-to-blue gradient, glowing blobs behind text | S, C | P2 | H2a, H29, A A1 |
