#!/usr/bin/env bash
# When I run plan-tests
# Evidence: plan-work offers the --tests mode and its reference documents a Core Workflow
if grep -q -- '--tests' skills/plan-work/SKILL.md \
   && grep -q "## Core Workflow" skills/plan-work/REFERENCE-tests.md; then
  exit 0
fi
echo "plan-work does not document the --tests mode with a Core Workflow"
exit 1
