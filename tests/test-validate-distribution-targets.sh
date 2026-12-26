#!/usr/bin/env bash
# story: e90s03
# Fixture test for scripts/validate-distribution-targets.sh: the real manifest passes;
# a host listed twice, two hosts on one path, an unknown mode or owner, and a manifest
# that misses a host the installer writes all fail.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VALIDATE="$REPO_ROOT/scripts/validate-distribution-targets.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FAILURES=0

expect_fail() { # $1 = label, $2 = manifest body
  printf '%s\n' "$2" > "$TMP/m.yaml"
  if bash "$VALIDATE" --manifest "$TMP/m.yaml" --no-installer-check >/dev/null 2>&1; then
    echo "FAIL: accepted $1"; FAILURES=$((FAILURES + 1))
  else
    echo "ok  : rejects $1"
  fi
}

bash "$VALIDATE" >/dev/null || { echo "FAIL: repo manifest rejected"; bash "$VALIDATE"; exit 1; }
echo "ok  : repo manifest passes, installer paths covered"

expect_fail "a host with two owners" 'version: 1
hosts:
  - {id: pi, owner: install, path: .pi/agent/skills, mode: skill-links}
  - {id: pi, owner: package, path: .pi/agent/packages, mode: dir-link}'
expect_fail "two hosts on one path" 'version: 1
hosts:
  - {id: gemini, owner: install, path: .gemini/config/plugins/bigpowers, mode: dir-link}
  - {id: antigravity, owner: install, path: .gemini/config/plugins/bigpowers, mode: dir-link}'
expect_fail "an unknown mode" 'version: 1
hosts:
  - {id: claude, owner: install, path: .claude/skills, mode: copy-everything}'
expect_fail "an unknown owner" 'version: 1
hosts:
  - {id: claude, owner: someone, path: .claude/skills, mode: skill-links}'
expect_fail "an absolute path" 'version: 1
hosts:
  - {id: claude, owner: install, path: /root/.claude/skills, mode: skill-links}'

printf 'version: 1\nhosts:\n  - {id: claude, owner: install, path: .claude/skills, mode: skill-links}\n' > "$TMP/m.yaml"
if bash "$VALIDATE" --manifest "$TMP/m.yaml" >/dev/null 2>&1; then
  echo "FAIL: accepted a manifest that misses hosts the installer writes"; FAILURES=$((FAILURES + 1))
else
  echo "ok  : rejects a manifest that misses installer hosts"
fi

[[ $FAILURES -eq 0 ]] || exit 1
echo "PASS: validate-distribution-targets"
