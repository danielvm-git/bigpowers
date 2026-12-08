#!/usr/bin/env bash
# story: e44s03
# Migration plan builder and dry-run preview for migrate-version.sh

if [ -n "${MIGRATE_VERSION_PLAN_LOADED:-}" ]; then return 0; fi
MIGRATE_VERSION_PLAN_LOADED=1

migrate_build_plan() {
  echo "migrate-version: building migration plan from $REGISTRY …"

  MIGRATION_PLAN="$(node "$MIGRATE_BUNDLE" plan "$REGISTRY" "$DETECTED" "$INSTALLED")"

  MIGRATION_COUNT="$(node "$BP_YAML" len <<< "$MIGRATION_PLAN" 2>/dev/null)"

  if [ "${MIGRATION_COUNT:-0}" -eq 0 ]; then
    echo "migrate-version: no applicable migrations for $DETECTED → $INSTALLED — stamping version only"
  fi

  echo "migrate-version: $MIGRATION_COUNT migration(s) to apply"

  if [ "$VERBOSE" = "true" ]; then
    node "$MIGRATE_BUNDLE" describe <<< "$MIGRATION_PLAN"
  fi
}

migrate_backup_specs() {
  log_info "Creating backup: $BACKUP_DIR"
  rm -rf "$BACKUP_DIR"
  mkdir -p "$BACKUP_DIR"
  cp -r "$SPECS_DIR"/* "$BACKUP_DIR"/ 2>/dev/null || true
  rm -rf "$BACKUP_DIR/.pre-upgrade-backup" 2>/dev/null || true
}

migrate_print_dry_run() {
  echo ""
  echo "=========================================="
  echo "  DRY RUN — no changes will be made"
  echo "=========================================="
  echo ""
  echo "Detected version: $DETECTED"
  echo "Target version:   $INSTALLED"
  echo "Migrations:"
  node "$MIGRATE_BUNDLE" dry-run "$MIGRATIONS_DIR" <<< "$MIGRATION_PLAN" 2>/dev/null

  echo ""
  echo "Run without --dry-run to apply these migrations."
}

