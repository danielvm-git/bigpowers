---
bug_id: BUG-2026-12-20-okf-printf-locale
status: resolved
severity: medium
scope: validators
title: validate-okf prints wrong scores and errors under decimal-comma locales
---

# BUG-2026-12-20-okf-printf-locale

## Symptom
Found by the `okf-bundles` golden gate on a machine with a Brazilian macOS locale:

```
scripts/lib/validate-okf-kinds.sh: line 196: printf: 0.77: invalid number
PASS GOLDEN-2026-07-05.okf.md (score=0,0, gate=fail, threshold=100,0)
```

The PASS line shows a wrong score (`0,0` instead of `0.8`), stderr is noisy, and
the `okf-bundles` gate exits 1.

## Root Cause
`validate_report_bundle` formatted the score and threshold with bash `printf "%.1f"`.
bash `printf` follows `LC_NUMERIC` (and `LC_ALL`). Under de_DE, pt_BR or fr_FR the
decimal separator is a comma, so `0.77` is "invalid" and bash prints `0,0`.

## Fix
Found and fixed in `scripts/lib/validate-okf-kinds.sh`, by formatting the numbers in
Python instead of bash `printf`. Pinning `LC_NUMERIC=C` was tried first and is not
enough: a caller that sets `LC_ALL` overrides it.

While this was in review, `main` replaced that bash validator with `scripts/validate-okf.js`
(88715a00, "run the OKF validator and YAML readers on Node"). Node's number formatting
does not follow the shell locale, so the bug is gone upstream and the bash fix was
dropped in the merge. This change keeps the regression test and the bug record.

## Regression test
`tests/test-okf-locale.sh`, registered as the `okf-locale` golden gate. It validates one
report bundle under `LC_ALL=C` and under a decimal-comma locale and requires the same
score and no `printf:` error. It failed against the bash validator and passes against the Node one. It skips with a
message if no such locale is installed.

## Separate finding (not fixed here)
`tests/test-okf-bundles.sh` took about 500 s on the bash validator because `specs/verifications/reports/`
holds 1835 bundles. Re-measure on the Node validator.

## Verify
- `bash tests/test-okf-locale.sh`
- `bash tests/test-okf-bundles.sh`
- `bash scripts/run-verification-gates.sh`
