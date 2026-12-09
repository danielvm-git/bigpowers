---
bug_id: BUG-2026-12-09-okf-references-order-nondeterministic
status: fixed
severity: low
scope: okf-add-references / skills-wiki
title: "okf-add-references wrote the references list of the OKF concept pages in a different order on every run"
files_changed: "scripts/okf-add-references.js (replaces okf-add-references.py)"
approach: "Visit the skill names a description mentions in sorted order"
risk_level: low
commit_message: "fix(okf): write concept references in a stable order"
---

# BUG-2026-12-09: OKF concept references change order between runs

Found while checking the renderer port (PR #252): two renders of the same tree differed in 7 to 8 of 80
`specs/skills-wiki/skills/*.md` files.

## Problem

`okf-add-references.py` added the skills a page's description names by looping over `skill_names`, a Python
`set` of strings. String hashing is randomized per process, so the loop order, and with it the order of the
`references:` entries, changed on each run. Every `sync-skills.sh --okf` could dirty a handful of tracked pages
with no content change.

## Fix

`scripts/okf-add-references.js` visits the names in sorted order (graph edges still come first, in graph order).
Checked on 80 real pages against the Python with `sorted(...)` added: the pages, the stderr count and the index
built from them are byte-identical.

## Verify

- `node --test tests/okf-benchmark.test.js`
