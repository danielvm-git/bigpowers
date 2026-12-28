#!/usr/bin/env bash
# And I should define verifiable success criteria for every step
# Evidence: plan-work mandates a verify: command on every step and gates on success criteria
if grep -q "verify:" skills/plan-work/SKILL.md && grep -q "success criteria" skills/plan-work/SKILL.md; then
  exit 0
fi
echo "No evidence of verifiable success criteria mandate in plan-work"
exit 1
