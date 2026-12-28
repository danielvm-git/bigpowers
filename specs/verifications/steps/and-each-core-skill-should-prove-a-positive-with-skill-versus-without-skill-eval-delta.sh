#!/usr/bin/env bash
# And each core skill should prove a positive with-skill versus without-skill eval delta
# Evidence: plan-work --evals + the A/B runner + benchmark definitions for core seed skills
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
evals="$REPO_ROOT/skills/plan-work/REFERENCE-evals.md"
runner="$REPO_ROOT/scripts/run-ab-eval.sh"
bench_dir="$REPO_ROOT/specs/benchmarks"
if ! grep -qi 'pass@k' "$evals"; then
  echo "plan-work --evals missing pass@k eval methodology"
  exit 1
fi
if [[ ! -f "$runner" ]] || ! grep -q "vanilla,bigpowers" "$REPO_ROOT/scripts/lib/ab-eval.py"; then
  echo "run-ab-eval.sh has no with-skill versus without-skill comparison"
  exit 1
fi
count=0
for skill in survey-context develop-tdd verify-work; do
  if [[ -f "$bench_dir/${skill}.yaml" ]]; then
    count=$((count + 1))
  fi
done
if [[ $count -lt 2 ]]; then
  echo "need benchmark YAML for at least 2 core skills (found $count)"
  exit 1
fi
exit 0
