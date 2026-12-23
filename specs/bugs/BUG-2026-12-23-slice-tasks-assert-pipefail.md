---
bug_id: BUG-2026-12-23-slice-tasks-assert-pipefail
status: fixed
severity: medium
scope: planning checks
title: "The slice-tasks artifact check says no task files exist when there are hundreds"
files_changed: "scripts/lib/assert-planning-artifacts.sh, tests/test-artifact-assertions.sh"
approach: "Test for the text of `find` without a pipe."
risk_level: low
commit_message: "fix(planning): find task files without a pipe that can fail"
---

# BUG-2026-12-23-slice-tasks-assert-pipefail

GitHub issue #183.

## Problem

The script runs `find ... | grep -q .` under `pipefail`. `grep -q` exits at the first match, `find` is killed by SIGPIPE and the pipeline fails.

## Fix

Test for the text of `find` without a pipe.

## Verify

- `bash tests/test-artifact-assertions.sh`
