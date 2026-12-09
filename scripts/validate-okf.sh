#!/usr/bin/env bash
# story: e38s09 e45s02
# validate-okf.sh — kind-aware, fail-closed provenance gate for OKF bundles.
# The implementation is Node: scripts/validate-okf.js (same flags and exit codes).
exec node "$(dirname "${BASH_SOURCE[0]}")/validate-okf.js" "$@"
