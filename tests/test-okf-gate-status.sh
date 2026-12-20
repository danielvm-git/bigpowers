#!/usr/bin/env bash
# story: BUG-2026-12-09-okf-rejects-audit-pass-warn
# Every gate_status that audit-compliance-report.sh can write must pass the OKF
# validator. The emitter gained pass-warn (score 94-96) while the validator still
# listed pass|fail|concerns|waived, so a score drop from 97 to 96 turned the
# okf-bundles gate red even though the audit itself exits 0.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"
source scripts/lib/audit-compliance-report.sh

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
pass=0; fail=0
ok()  { printf 'ok   %s\n' "$1"; pass=$((pass + 1)); }
bad() { printf 'FAIL %s\n' "$1"; fail=$((fail + 1)); }

# write_bundle <file> <score> <gate_status>
write_bundle() {
  cat > "$1" <<EOF
---
okf_kind: verification-report
okf_version: "0.1"
type: VerificationReport
score: $2
gate_status: "$3"
threshold: 94
total_pass: 95
total_fail: 3
total_waived: 0
generated_by: scripts/audit-compliance.sh
generated_at: "2026-12-09T00:00:00Z"
git_commit: "0000000"
---

# Compliance Audit
EOF
}

# Every score the audit can compute, mapped through the emitter, must validate.
statuses=""
for score in $(seq 0 100); do
  status="$(audit_gate_status "$score")"
  case " $statuses " in *" $status "*) ;; *) statuses="$statuses $status" ;; esac
  # one bundle per distinct status is enough; the validator does not read the score band
  [ -f "$WORK/$status.okf.md" ] || write_bundle "$WORK/$status.okf.md" "$score" "$status"
done

for status in $statuses; do
  if bash scripts/validate-okf.sh --bundle "$WORK/$status.okf.md" >/dev/null 2>&1; then
    ok "validator accepts gate_status '$status' (emitted by audit_gate_status)"
  else
    bad "validator rejects gate_status '$status', which audit_gate_status emits"
  fi
done

case " $statuses " in *" pass-warn "*) ok "audit_gate_status still has a pass-warn band" ;; *) bad "pass-warn band vanished: update this test and the validator together" ;; esac

# The validator is still strict about unknown values.
write_bundle "$WORK/bogus.okf.md" 96 "pass-wrn"
if bash scripts/validate-okf.sh --bundle "$WORK/bogus.okf.md" >/dev/null 2>&1; then
  bad "validator accepted an unknown gate_status"
else
  ok "validator rejects an unknown gate_status"
fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
