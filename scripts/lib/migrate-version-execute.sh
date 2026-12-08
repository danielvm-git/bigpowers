#!/usr/bin/env bash
# story: e44s03
# Migration execution loop for migrate-version.sh

if [ -n "${MIGRATE_VERSION_EXECUTE_LOADED:-}" ]; then return 0; fi
MIGRATE_VERSION_EXECUTE_LOADED=1

migrate_execute_migrations() {
  local MIG_LIST mig_json MIG_ID MIG_FILE MIG_TITLE BUNDLE_PATH T_LIST tjson action VERIFY_CMDS VERIFY_OK vcmd

  echo ""
  echo "Applying migrations …"
  SUCCEEDED=()
  FAILED=()
  SKIPPED=()
  SUCCEEDED_COUNT=0
  FAILED_COUNT=0
  SKIPPED_COUNT=0
  UNCERTAINTY_COUNT=0

  MIG_LIST="$(node "$BP_YAML" lines <<< "$MIGRATION_PLAN")"
  while IFS= read -r mig_json; do
    [ -z "$mig_json" ] && continue
    MIG_ID="$(migrate_json_field "$mig_json" id)"
    MIG_FILE="$(migrate_json_field "$mig_json" file)"
    MIG_TITLE="$(migrate_json_field "$mig_json" title)"

    BUNDLE_PATH="$MIGRATIONS_DIR/$MIG_FILE"
    if [ ! -f "$BUNDLE_PATH" ]; then
      log_warn "$MIG_ID: bundle file not found — skipping"
      SKIPPED+=("$MIG_ID:bundle_missing")
      continue
    fi

    echo ""
    echo "── $MIG_ID: $MIG_TITLE ──"

    T_LIST="$(node "$MIGRATE_BUNDLE" transforms "$BUNDLE_PATH" 2>/dev/null)"
    while IFS= read -r tjson; do
      [ -z "$tjson" ] && continue
      action="$(migrate_json_field "$tjson" action)"
      apply_transform "$MIG_ID" "$action" "$tjson"
    done <<< "$T_LIST"

    VERIFY_CMDS="$(node "$MIGRATE_BUNDLE" verifies "$BUNDLE_PATH" 2>/dev/null)"

    VERIFY_OK=true
    while IFS= read -r vcmd; do
      [ -z "$vcmd" ] && continue
      log_info "verify: $vcmd"
      if eval "$vcmd" 2>&1; then
        log_done "verify passed"
      else
        log_fail "verify failed"
        VERIFY_OK=false
      fi
    done <<< "$VERIFY_CMDS"

    if [ "$VERIFY_OK" = "true" ]; then
      SUCCEEDED+=("$MIG_ID")
    else
      FAILED+=("$MIG_ID")
    fi
  done <<< "$MIG_LIST"
}
