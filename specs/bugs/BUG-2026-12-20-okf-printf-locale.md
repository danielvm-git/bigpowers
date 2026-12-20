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
Format both numbers in Python (`'%.1f' % float(x)`), which ignores locale, and print
them with `printf %s`. Pinning `LC_NUMERIC=C` was tried first and is not enough: a
caller that sets `LC_ALL` overrides it.

## Regression test
`tests/test-okf-locale.sh`, registered as the `okf-locale` golden gate. It validates one
report bundle under `LC_ALL=C` and under a decimal-comma locale and requires the same
score and no `printf:` error. It skips with a message if no such locale is installed.

## Separate finding (not fixed here)
`tests/test-okf-bundles.sh` takes about 500 s because `specs/verifications/reports/`
holds 1835 bundles and the validator starts Python for each one.

## Verify
- `bash tests/test-okf-locale.sh`
- `bash tests/test-okf-bundles.sh`
- `bash scripts/run-verification-gates.sh`
