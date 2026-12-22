#!/usr/bin/env bash
# story: e58s01 e58s07
# test-ab-eval.sh — unit tests of the A/B eval harness: fake agents only, no Docker, no network,
# no cost. The container isolation tests in tests/test_ab_sandbox.py skip unless the sandbox is up.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lib/python-env.sh
"$PYTHON" -m unittest discover -s tests -p 'test_ab_*.py'
bash scripts/run-ab-eval.sh --dry-run >/dev/null
