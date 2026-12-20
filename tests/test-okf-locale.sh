#!/usr/bin/env bash
# story: e83s03
# test-okf-locale.sh — the OKF validator must not depend on the caller's LC_NUMERIC.
#
# BUG-2026-12-20-okf-printf-locale: validate-okf-kinds.sh printed scores with
# printf "%.1f". Under a decimal-comma locale (de_DE, pt_BR, fr_FR) bash printf
# rejects "0.77" ("invalid number") and prints "0,0", so the PASS line carried a
# wrong score and stderr was noisy. The report must read the same in every locale.
set -euo pipefail
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

BUNDLE=$(ls specs/verifications/reports/GOLDEN-*.okf.md 2>/dev/null | head -1 || true)
[ -n "$BUNDLE" ] || { echo "skip: no OKF report bundle to validate"; exit 0; }

LOCALE=""
installed=$(locale -a 2>/dev/null || true)
for candidate in de_DE.UTF-8 pt_BR.UTF-8 fr_FR.UTF-8; do
  if grep -qx "$candidate" <<<"$installed"; then LOCALE="$candidate"; break; fi
done
[ -n "$LOCALE" ] || { echo "skip: no decimal-comma locale installed"; exit 0; }

c_out=$(LC_ALL=C bash scripts/validate-okf.sh --bundle "$BUNDLE" 2>&1) || true
l_out=$(LC_ALL="$LOCALE" bash scripts/validate-okf.sh --bundle "$BUNDLE" 2>&1) || true

fail=0
if grep -qE 'printf:' <<<"$l_out"; then
  echo "FAIL: printf error under $LOCALE:"; grep 'printf:' <<<"$l_out"; fail=1
fi
c_score=$(grep -oE 'score=[^,)]*[,.]?[0-9]*' <<<"$c_out" | head -1)
l_score=$(grep -oE 'score=[^,)]*[,.]?[0-9]*' <<<"$l_out" | head -1)
if [ "$c_score" != "$l_score" ]; then
  echo "FAIL: score differs: C='$c_score' $LOCALE='$l_score'"; fail=1
fi

[ "$fail" -eq 0 ] || exit 1
echo "ok  : OKF validator output is locale-independent ($LOCALE matches C)"
