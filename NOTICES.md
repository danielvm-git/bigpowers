# Third-Party Notices

This file credits the upstream sources that the `simple-english`, `audit-ui` and
`audit-ux` skills absorb and synthesize. The bigpowers repository is MIT-licensed (see [LICENSE](LICENSE),
© 2026 Daniel VM). The works below retain their original copyright notices under
their MIT licenses.

## skills/simple-english — ASD-STE100 Simplified Technical English synthesis

The `simple-english` skill is a synthesis of three MIT-licensed skills. It
combines the strongest parts of each into one canonical skill, rewritten to
pass this repo's own STE gate and adapted to the bigpowers skill format.

### AminBlg/SimpleEnglish

- Source: https://github.com/AminBlg/SimpleEnglish
- License: MIT — Copyright (c) 2026 AminBlg
- Absorbed: the 53-rule catalog, the slop-to-simple substitution table, the
  modal ladder, the doc-type adaptations, and the `ste_lint.py` regex checks (now `scripts/ste-lint.js`)
  (sentence length, contractions, banned modals, perfect tense, "-ing"
  clauses, semicolons, Latin abbreviations, slop words, trailing conditions,
  synonym rotation).

### JuanMarchetto/doc-standards-skill

- Source: https://github.com/JuanMarchetto/doc-standards-skill
- License: MIT — Copyright (c) 2026 Juan Marchetto
- Absorbed: the terminology-drift synonym-set detector, the Vale handoff
  pattern, the structural checks (heading hierarchy, non-descriptive link
  text), and the AI-readability / retrieval rules.

### cfcosta/writing-styles

- Source: https://github.com/cfcosta/writing-styles
- License: MIT — Copyright 2026 Cainã Costa
  <github.writing-styles@cfcosta.com>
- Absorbed: the core-limits table, the word-selection decision flow, and the
  dictionary entry format conventions.

### Inspiration only (no text reproduced)

- cicorias/skills (`simplified-technical-english`): the Write / Rewrite /
  Review output-mode concept informed the check-mode report format. No text
  was copied. The upstream repository declares no license; all rights are
  reserved by default, so it is treated as inspiration only.

## ASD-STE100 trademark and scope

ASD-STE100 Simplified Technical English is a registered trademark of ASD
(AeroSpace and Defence Industries Association of Europe). The standard is
maintained by the STEMG (Simplified Technical English Maintenance Group).

The `simple-english` skill is an unofficial aid. It is not affiliated with or
endorsed by ASD or STEMG. The 53 writing rules are paraphrased from
ASD-STE100 Issue 9 (2025-01-15) for educational use. No spec text is
reproduced. The official ASD-STE100 dictionary (about 900 approved words and
about 1200 unapproved words with alternatives) is copyrighted and is **not**
reproduced or distributed in this repository.

No tool can guarantee ASD-STE100 compliance. Final approval rests with the
writer. The official standard is a free download at
https://asd-ste100.org.

## skills/audit-ui — UI review rules (FORK-014)

The `audit-ui` rule catalogue restates rules, thresholds and measurement ideas
from three design packs, read at fixed pins. No pack text or code is
reproduced: the rule files and the scripts are written for this repository.
The per-rule mapping and what was left out live in
`skills/audit-ui/references/SOURCES.md`.

### Inspiration only (no text or code reproduced)

- Hallmark — https://github.com/Nutlope/hallmark at `04977e15`. License: MIT —
  Copyright (c) 2026 Hallmark contributors. Informed: the Floor / Reflex /
  Finish tiers, the product-screen gates, the covered-text and capture
  methods, the fresh-context review, the redesign record.
- modern-web-guidance — https://github.com/GoogleChrome/modern-web-guidance at
  `2b4aa13a`. License: Apache-2.0. Informed: the WCAG-anchored thresholds and
  the behaviour rules (focus, targets, reflow, text spacing, truncation).
- anti-slop-frontend — npm `@blackbelt-technology/anti-slop-frontend@0.11.0`,
  adapted from https://github.com/Leonxlnx/taste-skill at `18dfc928`. License:
  MIT — Copyright (c) 2026 Leonxlnx. Informed: the Design Read profile switch,
  the universal tells, the diff-scoped literal count, the redesign protocol.

## skills/audit-ux — UX walk rules, patterns and test values (FORK-015)

The `audit-ux` rule and pattern catalogues restate heuristics, guidelines and
design-system patterns in this repository's own words. The per-source mapping,
licences and what was left out live in `skills/audit-ux/references/SOURCES.md`.

### Reproduced under licence

- Big List of Naughty Strings — https://github.com/minimaxir/big-list-of-naughty-strings
  at `db33ec7b1d5d`. About 30 strings appear in
  `skills/audit-ux/fixtures/test-values.json` (entries marked `"src": "blns"`).
  License: MIT.

  ```
  The MIT License (MIT)

  Copyright (c) 2015-2020 Max Woolf

  Permission is hereby granted, free of charge, to any person obtaining a copy
  of this software and associated documentation files (the "Software"), to deal
  in the Software without restriction, including without limitation the rights
  to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
  copies of the Software, and to permit persons to whom the Software is
  furnished to do so, subject to the following conditions:

  The above copyright notice and this permission notice shall be included in all
  copies or substantial portions of the Software.

  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
  IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
  FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
  AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
  LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
  OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
  SOFTWARE.
  ```

### Inspiration only (no text or code reproduced)

- Design systems: GOV.UK, Home Office, MOJ, DWP and Scottish Government (OGL
  v3); Cloudscape and Carbon (Apache-2.0); PatternFly and Primer (MIT); SAP
  Fiori, Oracle, Atlassian, Shopify Polaris, Maersk, GitLab Pajamas, Camunda,
  Royal Navy and Flair (cited and paraphrased). Informed: the pattern catalogue
  (save and new, bulk work, drafts, delete levels, empty states, saving rules).
- Heuristics and methods: Nielsen (heuristics, severity, response times), the
  cognitive walkthrough (Wharton et al.), Shneiderman, Tognazzini, Bastien and
  Scapin, ISO 9241-110 (principle names only), Gerhardt-Powals, the Xerox
  checklist (Pierotti), Laws of UX, the Test Heuristics Cheat Sheet (Hendrickson,
  Lyndsay, Emery) and the Heuristic Test Strategy Model (Bach). Informed: the
  walk method, the rules and the unhappy-path sources.
- Standards and metrics: W3C WCAG 2.2; web.dev INP and LCP thresholds; Unicode
  CLDR collation through ICU.
