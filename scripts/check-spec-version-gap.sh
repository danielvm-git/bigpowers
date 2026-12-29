#!/usr/bin/env bash
# story: e83s05 e95s05
# story: BUG-2026-12-08-tier1-scripts-need-python
# check-spec-version-gap.sh — detect spec format gap (e44s02)
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BP_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
BP_YAML="$SCRIPT_DIR/lib/bp-yaml.js"

gap_usage() {
  cat <<'EOF'
Usage: check-spec-version-gap.sh [--help] [--project <dir>] [--json]
Exit codes: 0=no gap, 1=gap, 2=no specs, 3=blocked, 4=error
EOF
  exit 0
}

PROJECT_DIR="."
JSON_STDOUT=false
SKIP_BLOCK=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --help|-h) gap_usage ;;
    --project) PROJECT_DIR="${2:?}"; shift 2 ;;
    --json) JSON_STDOUT=true; shift ;;
    --skip-block) SKIP_BLOCK=true; shift ;;
    *) echo "unknown: $1" >&2; exit 4 ;;
  esac
done

PROJECT_DIR="$(cd "$PROJECT_DIR" 2>/dev/null && pwd)" || { echo "bad dir: $PROJECT_DIR" >&2; exit 4; }
SPECS="$PROJECT_DIR/specs"

gap_emit_json() {
  if $JSON_STDOUT; then echo "$1"; else echo "$1" >&2; fi
}

# Inside a checkout this is the last release tag, not package.json: the release does not commit back to
# main, so the committed version lags (BUG-2026-12-28-recorded-version-behind-tag). An installed package
# has no .git of its own and still answers with its package.json.
get_installed_version() {
  node "$SCRIPT_DIR/lib/cli-version.js" "$BP_ROOT" 2>/dev/null || echo "unknown"
}

gap_yaml_get() {
  [[ ! -f "$1" ]] && { echo ""; return; }
  node "$BP_YAML" get "$1" "$2" 2>/dev/null || echo ""
}

# gap_json <applicable-migrations-json> <key=value>... — the result object,
# printed with Python json.dumps spacing. Values that parse as JSON stay typed.
gap_json() {
  node -e '
const [app, ...pairs] = process.argv.slice(1);
const migrations = JSON.parse(app || "[]");
const out = {};
for (const pair of pairs) {
  const [key, raw] = [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)];
  if (key === "applicable_migrations") {
    out.applicable_migrations = migrations.length;
    out.migration_ids = migrations.map((m) => m.id);
    continue;
  }
  try { out[key] = JSON.parse(raw); } catch { out[key] = raw; }
}
const dumps = (v) => (Array.isArray(v) ? `[${v.map(dumps).join(", ")}]`
  : v && typeof v === "object" ? `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${dumps(x)}`).join(", ")}}`
  : JSON.stringify(v));
console.log(dumps(out));
' "$@"
}

version_lt() {
  if [[ "$1" == "$2" ]]; then return 1; fi
  local IFS=.; local a=($1) b=($2)
  for i in "${!a[@]}"; do
    local av="${a[$i]:-0}" bv="${b[$i]:-0}"
    if (( av < bv )); then return 0; fi
    if (( av > bv )); then return 1; fi
  done
  return 1
}

is_protected_branch() {
  [[ "$1" == "main" || "$1" == "master" ]]
}

on_feature_branch() {
  local branch="$1"
  [[ -n "$branch" ]] || return 1
  is_protected_branch "$branch" && return 1
  return 0
}

yaml_value_set() {
  local value="$1"
  [[ -n "$value" ]] || return 1
  [[ "$value" == "null" || "$value" == "None" ]] && return 1
  return 0
}

has_dirty_specs() {
  # Test the captured output, not `git status | grep -q .` — a pipefail race (BUG-2026-11-02-pipefail-pipe-race).
  [[ -d "$SPECS" ]] && [[ -n "$(git -C "$PROJECT_DIR" status --porcelain -- specs/ 2>/dev/null)" ]]
}

is_blocking_active_flow() {
  local flow="$1"
  yaml_value_set "$flow" || return 1
  case "$flow" in build_epic|develop_tdd|fix_bug) return 0 ;; esac
  return 1
}

find_migrations() {
  local ver="$1" reg="$BP_ROOT/specs/migrations/registry.okf.md"
  [[ ! -f "$reg" ]] && { echo "[]"; return; }
  node - "$BP_YAML" "$ver" "$reg" <<'JS' 2>/dev/null
const { frontmatter } = require(process.argv[2]);
const [ver, reg] = process.argv.slice(3);
// Python tuple order: (2, 1) < (2, 1, 0)
const vt = (v) => String(v).replace(/^v+/, '').split('.').slice(0, 3).map((p) => (/^\d+$/.test(p) ? Number(p) : 0));
const lt = (a, b) => {
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) if (a[i] !== b[i]) return a[i] < b[i];
  return a.length < b.length;
};
const dt = vt(ver);
const out = [];
for (const m of frontmatter(reg).migrations || []) {
  if (!['implemented', 'planned'].includes(m.status)) continue;
  if (!lt(dt, vt(m.since_version ?? '0'))) continue;
  out.push({ id: m.id, since_version: m.since_version, order: m.order ?? 0, depends_on: m.depends_on ?? [],
    actions_needed: m.actions_needed ?? [], status: m.status ?? '' });
}
console.log(JSON.stringify(out));
JS
}

# Echoes the trigger name that makes work "active", or "" when none fires.
check_active_work() {
  local branch af
  branch=$(git -C "$PROJECT_DIR" branch --show-current 2>/dev/null || echo "")
  if on_feature_branch "$branch"; then echo "feature_branch"; return; fi
  if has_dirty_specs; then echo "dirty_specs"; return; fi
  af=$(gap_yaml_get "$SPECS/state.yaml" "active_flow")
  if is_blocking_active_flow "$af"; then echo "active_flow"; return; fi
  echo ""
}

# Main
[[ ! -d "$SPECS" ]] && { gap_emit_json '{"gap":false,"reason":"NO_SPECS"}'; exit 2; }
IV=$(get_installed_version)
TRIGGER=""
[ "$SKIP_BLOCK" != "true" ] && TRIGGER=$(check_active_work)
if [[ -n "$TRIGGER" ]]; then
  gap_emit_json '{"gap":true,"blocked":true,"reason":"ACTIVE_WORK","trigger":"'"$TRIGGER"'","installed_version":"'"$IV"'"}'
  exit 3
fi

# bigpowers' own specs/ are the reference for the format, and carry no stamp: the version moves on every
# release and the release does not commit. Checking them against the version would only compare a stale
# number with a fresh one.
if [[ "$PROJECT_DIR" == "$BP_ROOT" ]]; then
  gap_emit_json '{"gap":false,"source_tree":true,"installed_version":"'"$IV"'","detection_method":"source_tree","confidence":"high"}'
  exit 0
fi

SV=$(gap_yaml_get "$SPECS/state.yaml" "bigpowers_version")

if yaml_value_set "$SV"; then
  if [[ "$SV" == "$IV" ]]; then
    gap_emit_json '{"gap":false,"stamp":true,"detected_version":"'"$SV"'","installed_version":"'"$IV"'","detection_method":"stamp","confidence":"high"}'
    exit 0
  fi
  APP=$(find_migrations "$SV")
  gap_emit_json "$(gap_json "$APP" gap=true stamp=true "detected_version=\"$SV\"" detection_method=stamp \
    "installed_version=\"$IV\"" applicable_migrations= confidence=high active_work_blocked=false)"
  exit 1
fi

# Fingerprint
DV=""; CONF="medium"; MARKERS=()
[[ -f "$SPECS/STATE.md" ]] && { DV="1.0.0"; CONF="high"; MARKERS+=("STATE.md"); }
[[ -f "$SPECS/state.yaml" ]] && { [[ -z "$DV" ]] && { DV="2.0.0"; MARKERS+=("state.yaml"); } || MARKERS+=("state.yaml (dual-era)"); }
for f in release-plan.yaml execution-status.yaml product/SCOPE_LATEST.yaml metrics/cycle-times.yaml; do
  [[ -f "$SPECS/$f" ]] && { MARKERS+=("$f"); [[ -z "$DV" ]] && DV="2.0.0"; }
done
if [[ -f "$SPECS/state.yaml" ]]; then
  ec=$(gap_yaml_get "$SPECS/state.yaml" "epic_cycle.current_step")
  if yaml_value_set "$ec"; then
    MARKERS+=("epic_cycle"); [[ "$DV" == "2.0.0" ]] && DV="2.20.0"
  fi
fi
if ls "$SPECS"/epics/*/epic.yaml 2>/dev/null | head -1 | grep -q .; then
  MARKERS+=("epic capsules"); [[ "$DV" == "2.0.0" ]] && DV="2.20.0"; [[ -z "$DV" ]] && DV="2.20.0"
fi
[[ -z "$DV" ]] && { DV="unknown"; CONF="low"; }

if [[ "$DV" != "unknown" ]] && ! version_lt "$DV" "$IV"; then
  [[ "$DV" == "$IV" ]] && { gap_emit_json '{"gap":false,"stamp":false,"detected_version":"'"$DV"'","installed_version":"'"$IV"'","detection_method":"fingerprint","confidence":"'"$CONF"'"}'; exit 0; }
fi

APP=$(find_migrations "$DV")
MJ=$(printf '%s\n' "${MARKERS[@]}" | node -e 'console.log(JSON.stringify(require("fs").readFileSync(0, "utf8").split("\n").map((l) => l.trim()).filter(Boolean)))' 2>/dev/null || echo "[]")

gap_emit_json "$(gap_json "$APP" gap=true stamp=false "detected_version=\"$DV\"" detection_method=fingerprint \
  "installed_version=\"$IV\"" applicable_migrations= "confidence=\"$CONF\"" active_work_blocked=false "matched_markers=$MJ")"
exit 1
