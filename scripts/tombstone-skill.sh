#!/usr/bin/env bash
# story: e53s02
# story: e56s02
# tombstone-skill.sh — replace a retired skill's SKILL.md with a stub that says
# where its job went, keep every story tag, and register it in specs/tombstones.yaml.
#
# Usage: bash scripts/tombstone-skill.sh <old-name> <new-skill>
#        bash scripts/tombstone-skill.sh <old-name> --script <path>
#        bash scripts/tombstone-skill.sh <old-name> --rule <doc.md[#anchor]>
#        bash scripts/tombstone-skill.sh <old-name> --removed
# Add --prune to delete the folder's other files (move what you keep first).

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/skill-common.sh"
resolve_repo_root
cd "$REPO_ROOT"

usage() { sed -n '4,13p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }
die() { echo "ERROR: $*" >&2; exit 1; }

NAME_PATTERN='^[a-z][a-z0-9-]*$'
PATH_PATTERN='^[A-Za-z0-9_][A-Za-z0-9_./-]*(#[a-z0-9-]+)?$'
KIND="skill" TARGET="" OLD_NAME="" PRUNE=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --help|-h) usage; exit 0 ;;
    --script) KIND="script"; TARGET="${2:-}"; shift 2 || die "--script needs a path" ;;
    --rule) KIND="rule"; TARGET="${2:-}"; shift 2 || die "--rule needs a document" ;;
    --removed) KIND="removed"; shift ;;
    --prune) PRUNE=1; shift ;;
    -*) die "unknown flag: $1" ;;
    *) if [[ -z "$OLD_NAME" ]]; then OLD_NAME="$1"; else TARGET="$1"; fi; shift ;;
  esac
done

[[ -n "$OLD_NAME" ]] || { usage >&2; exit 1; }
# Threat-model mitigation (specs/security/epics/e53/THREAT_MODEL.md): validate
# every name and path before any filesystem use.
[[ "$OLD_NAME" =~ $NAME_PATTERN ]] || die "'$OLD_NAME' is not a valid skill name"
case "$KIND" in
  skill)
    [[ "$TARGET" =~ $NAME_PATTERN ]] || die "'$TARGET' is not a valid skill name" ;;
  script|rule)
    [[ "$TARGET" =~ $PATH_PATTERN && "$TARGET" != *..* ]] || die "'$TARGET' is not a repository path"
    [[ -f "${TARGET%%#*}" ]] || die "target file '${TARGET%%#*}' does not exist" ;;
  removed) TARGET="" ;;
esac

OLD_DIR="skills/${OLD_NAME}"
OLD_SKILL_MD="${OLD_DIR}/SKILL.md"
[[ -f "$OLD_SKILL_MD" ]] || die "$OLD_SKILL_MD does not exist"

# Every tag form counts, including `<!-- story: … -->`, and tags in files about to be pruned.
STORY_TAGS=$(grep -rhoE 'story:[[:space:]]*(e[0-9]+s[0-9]+|BUG-[A-Za-z0-9-]+)([[:space:]]+e[0-9]+s[0-9]+)*' "$OLD_DIR" \
  | sed -E 's/^story:[[:space:]]*//' | tr ' ' '\n' | grep -v '^$' | sort -u | sed 's/^/# story: /' || true)

case "$KIND" in
  skill)   SUMMARY="merged into ${TARGET}"; BODY="Use \`${TARGET}\` instead." ;;
  script)  SUMMARY="now the script ${TARGET}"; BODY="Run \`${TARGET}\` instead. No skill is needed." ;;
  rule)    SUMMARY="now a rule in ${TARGET}"; BODY="It is a rule, not a procedure: read \`${TARGET}\`." ;;
  removed) SUMMARY="removed"; BODY="It was removed with no replacement. The text stays in git history." ;;
esac

# `disable-model-invocation` keeps the stub out of the model's skill list where the host allows it.
{
  echo "---"
  [[ -n "$STORY_TAGS" ]] && echo "$STORY_TAGS"
  cat <<STUBEOF
name: ${OLD_NAME}
description: "TOMBSTONE — ${SUMMARY}. Kept until 3.0.0."
disable-model-invocation: true
---

# ${OLD_NAME} (tombstoned)

${BODY}

This stub keeps the old name working until version 3.0.0, and for at least 60 days.
STUBEOF
} > "${OLD_SKILL_MD}.tmp"
mv "${OLD_SKILL_MD}.tmp" "$OLD_SKILL_MD"
[[ "$PRUNE" -eq 1 ]] && find "$OLD_DIR" -mindepth 1 -maxdepth 1 ! -name SKILL.md -exec rm -rf {} +

TOMBSTONES_FILE="specs/tombstones.yaml"
[[ -f "$TOMBSTONES_FILE" ]] || echo "tombstones: []" > "$TOMBSTONES_FILE"

# Values flow through the environment, never interpolated into the python source.
TOMBSTONE_FILE="$TOMBSTONES_FILE" TOMBSTONE_OLD_NAME="$OLD_NAME" TOMBSTONE_KIND="$KIND" \
TOMBSTONE_TARGET="$TARGET" TOMBSTONE_CREATED_AT="$(date -u +"%Y-%m-%dT%H:%M:%SZ")" \
TOMBSTONE_VERSION="$(jq -r '.version' package.json 2>/dev/null)" \
python3 -c "
import os, yaml
path = os.environ['TOMBSTONE_FILE']
d = yaml.safe_load(open(path)) or {}
rows = d.get('tombstones') or []
rows.append({
    'old_name': os.environ['TOMBSTONE_OLD_NAME'],
    'target_kind': os.environ['TOMBSTONE_KIND'],
    'new_name_or_merge_target': os.environ['TOMBSTONE_TARGET'],
    'created_at': os.environ['TOMBSTONE_CREATED_AT'],
    'created_at_version': os.environ['TOMBSTONE_VERSION'],
})
yaml.safe_dump({'tombstones': rows}, open(path, 'w'), default_flow_style=False)
"

echo "Tombstoned: ${OLD_NAME} -> ${KIND}${TARGET:+ ${TARGET}}"
