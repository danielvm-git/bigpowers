#!/usr/bin/env bash
# story: e95s01
# test-host-guard-parity.sh — every host git guard reaches the verdict of hooks/pre-tool-use.sh.
# The fixture list is specs/verifications/fixtures/host-guard-parity.yaml.
#
# Usage: bash scripts/test-host-guard-parity.sh
set -euo pipefail
cd "$(dirname "$0")/.."
exec node scripts/test-host-guard-parity.js
