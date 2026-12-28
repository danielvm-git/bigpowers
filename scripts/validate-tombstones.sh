#!/usr/bin/env bash
# story: e53s02
# validate-tombstones.sh — confirm each registered tombstone's stub still
# resolves, and flag any whose one-release expiry window has passed.
#
# story: e56s02
# Usage: bash scripts/validate-tombstones.sh

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/skill-common.sh"
resolve_repo_root
cd "$REPO_ROOT"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

TOMBSTONES_FILE="specs/tombstones.yaml"
NAME_PATTERN='^[a-z][a-z0-9-]*$'
FAIL=0

if [[ ! -f "$TOMBSTONES_FILE" ]]; then
  echo -e "${GREEN}OK${NC}: no tombstones registered"
  exit 0
fi

CURRENT_VERSION=$(jq -r '.version' package.json 2>/dev/null)
MIN_AGE_DAYS=60

# A stub lives until the next major release after it was made, and at least 60 days.
is_expired() { # $1 = created_at_version, $2 = created_at
  [[ -n "$1" && -n "$2" ]] || return 1
  [[ "${CURRENT_VERSION%%.*}" -gt "${1%%.*}" ]] || return 1
  CREATED_AT="$2" MIN_AGE_DAYS="$MIN_AGE_DAYS" python3 -c "
import os, sys, datetime as dt
made = dt.datetime.fromisoformat(os.environ['CREATED_AT'].replace('Z', '+00:00'))
age = dt.datetime.now(dt.timezone.utc) - made
sys.exit(0 if age.days >= int(os.environ['MIN_AGE_DAYS']) else 1)
"
}

ROWS=$(python3 -c "
import yaml
d = yaml.safe_load(open('$TOMBSTONES_FILE')) or {}
for t in d.get('tombstones') or []:
    f = [t['old_name'], t.get('target_kind') or 'skill', t.get('new_name_or_merge_target') or '-',
         t.get('created_at_version') or '', str(t.get('created_at') or '')]
    print('|'.join(f))
")

if [[ -z "$ROWS" ]]; then
  echo -e "${GREEN}OK${NC}: no tombstones registered"
  exit 0
fi

target_ok() { # $1 = kind, $2 = target
  case "$1" in
    skill) [[ "$2" =~ $NAME_PATTERN && -f "skills/$2/SKILL.md" ]] && ! is_tombstone "skills/$2/SKILL.md" ;;
    script|rule) [[ "$2" != *..* && -f "${2%%#*}" ]] ;;
    removed) [[ "$2" == "-" ]] ;;
    *) return 1 ;;
  esac
}

while IFS='|' read -r old_name kind target created_version created_at; do
  [[ -z "$old_name" ]] && continue

  # Threat-model mitigation (specs/security/epics/e53/THREAT_MODEL.md): names
  # come back out of the ledger here and are used to build filesystem paths.
  if [[ ! "$old_name" =~ $NAME_PATTERN ]]; then
    echo -e "${RED}FAIL${NC}: '${old_name}' — not a valid skill name (must match ${NAME_PATTERN})"
    FAIL=1
    continue
  fi

  stub="skills/${old_name}/SKILL.md"
  if [[ ! -f "$stub" ]]; then
    echo -e "${RED}FAIL${NC}: ${old_name} — stub missing at ${stub}"
    FAIL=1
    continue
  fi
  if ! is_tombstone "$stub"; then
    echo -e "${RED}FAIL${NC}: ${old_name} — stub exists but is not a tombstone"
    FAIL=1
    continue
  fi
  if ! target_ok "$kind" "$target"; then
    echo -e "${RED}FAIL${NC}: ${old_name} — ${kind} target '${target}' does not resolve"
    FAIL=1
    continue
  fi

  if is_expired "$created_version" "$created_at"; then
    echo -e "${YELLOW}EXPIRED${NC}: ${old_name} — created at ${created_version}, now ${CURRENT_VERSION}; remove the stub and its ledger row"
    continue
  fi

  echo -e "${GREEN}OK${NC}: ${old_name} resolves to ${kind} ${target}"
done <<< "$ROWS"

exit "$FAIL"
