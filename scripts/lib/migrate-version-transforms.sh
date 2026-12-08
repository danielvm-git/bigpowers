#!/usr/bin/env bash
# story: e44s03
# story: BUG-2026-12-08-tier1-scripts-need-python
if [ -n "${MIGRATE_VERSION_TRANSFORMS_LOADED:-}" ]; then return 0; fi
MIGRATE_VERSION_TRANSFORMS_LOADED=1
apply_transform() {
  local mig_id="$1" action="$2" tjson="$3"

  case "$action" in
    convert_md_to_yaml)
      local src tgt hm unc_count arch
      src="$(migrate_json_field "$tjson" source)"
      tgt="$(migrate_json_field "$tjson" target)"
      arch="$(migrate_json_field "$tjson" archive_source)"
      if [ ! -f "$REPO_ROOT/$src" ]; then
        log_skip "$action: source '$src' not found"
        SKIPPED+=("$action:$src"); return
      fi
      hm="$(migrate_json_field "$tjson" heuristic_map)"
      node "$MIGRATE_BUNDLE" md-to-yaml "$REPO_ROOT/$src" "$REPO_ROOT/$tgt" "$hm"
      unc_count="$(node "$BP_YAML" field uncertainty <<< "$tjson" | node "$BP_YAML" len 2>/dev/null || echo 0)"
      UNCERTAINTY_COUNT=$((UNCERTAINTY_COUNT + unc_count))
      # Archive source file if requested
      if [ "$arch" = "true" ] || [ "$arch" = "True" ]; then
        local archive_dir="$REPO_ROOT/specs/archive"
        mkdir -p "$archive_dir"
        mv "$REPO_ROOT/$src" "$archive_dir/"
        log_done "$action: $src -> $tgt (source archived to specs/archive/)"
      else
        log_done "$action: $src -> $tgt"
      fi
      ;;

    rename_file)
      local src tgt
      src="$(migrate_json_field "$tjson" source)"
      tgt="$(migrate_json_field "$tjson" target)"
      if [ ! -e "$REPO_ROOT/$src" ]; then
        log_skip "$action: source '$src' not found — idempotent"
        SKIPPED+=("$action:$src"); return
      fi
      if [ -e "$REPO_ROOT/$tgt" ]; then
        log_skip "$action: target '$tgt' already exists — idempotent"
        SKIPPED+=("$action:$src"); return
      fi
      mkdir -p "$(dirname "$REPO_ROOT/$tgt")"
      mv "$REPO_ROOT/$src" "$REPO_ROOT/$tgt"
      log_done "$action: $src -> $tgt"
      ;;

    move_file)
      local src tgt
      src="$(migrate_json_field "$tjson" source)"
      tgt="$(migrate_json_field "$tjson" target)"
      if [ ! -e "$REPO_ROOT/$src" ]; then
        log_skip "$action: source '$src' not found"
        SKIPPED+=("$action:$src"); return
      fi
      if [ -e "$REPO_ROOT/$tgt" ]; then
        log_skip "$action: target '$tgt' already exists — idempotent"
        SKIPPED+=("$action:$src"); return
      fi
      mkdir -p "$(dirname "$REPO_ROOT/$tgt")"
      mv "$REPO_ROOT/$src" "$REPO_ROOT/$tgt"
      log_done "$action: $src -> $tgt"
      ;;

    delete_file)
      local path
      path="$(migrate_json_field "$tjson" path)"
      if [ ! -e "$REPO_ROOT/$path" ]; then
        log_skip "$action: '$path' not found — idempotent"
        SKIPPED+=("$action:$path"); return
      fi
      rm -f "$REPO_ROOT/$path"
      log_done "$action: $path"
      ;;

    set_yaml_key)
      local file key val if_missing
      file="$(migrate_json_field "$tjson" file)"
      key="$(migrate_json_field "$tjson" path)"
      [ -n "$key" ] || key="$(migrate_json_field "$tjson" key)"
      val="$(migrate_json_field "$tjson" value)"
      if_missing="$(migrate_json_field "$tjson" if_missing)"
      if [ "$if_missing" = "true" ] || [ "$if_missing" = "True" ]; then
        if migrate_yaml_get "$REPO_ROOT/$file" "$key" >/dev/null 2>&1; then
          log_skip "$action: $file $key already set (if_missing=true) — idempotent"
          SKIPPED+=("$action:$key")
          return
        fi
      fi
      node "$BP_YAML" set "$REPO_ROOT/$file" "$key" "$val"
      log_done "$action: $file $key = $val"
      ;;

    rename_yaml_key)
      local file old_key new_key old_val
      file="$(migrate_json_field "$tjson" file)"
      old_key="$(migrate_json_field "$tjson" old_key)"
      new_key="$(migrate_json_field "$tjson" new_key)"
      old_val="$(migrate_yaml_get "$REPO_ROOT/$file" "$old_key" 2>/dev/null)" || true
      if [ -z "${old_val:-}" ]; then
        log_skip "$action: key '$old_key' not found in $file"
        SKIPPED+=("$action:$old_key"); return
      fi
      node "$BP_YAML" rename "$REPO_ROOT/$file" "$old_key" "$new_key"
      log_done "$action: $file $old_key -> $new_key = $old_val"
      ;;

    delete_yaml_key)
      local file key
      file="$(migrate_json_field "$tjson" file)"
      key="$(migrate_json_field "$tjson" path)"
      [ -n "$key" ] || key="$(migrate_json_field "$tjson" key)"
      if ! migrate_yaml_get "$REPO_ROOT/$file" "$key" >/dev/null 2>&1; then
        log_skip "$action: key '$key' not found in $file — idempotent"
        SKIPPED+=("$action:$key"); return
      fi
      node "$BP_YAML" delete "$REPO_ROOT/$file" "$key"
      log_done "$action: $file $key"
      ;;

    create_file_from_template)
      local src tgt subs inline_tmpl
      src="$(migrate_json_field "$tjson" source)"
      tgt="$(migrate_json_field "$tjson" target)"
      subs="$(migrate_json_field "$tjson" substitutions)"
      inline_tmpl="$(migrate_json_field "$tjson" template)"
      if [ -e "$REPO_ROOT/$tgt" ]; then
        log_skip "$action: target '$tgt' already exists — idempotent"
        SKIPPED+=("$action:$tgt"); return
      fi
      mkdir -p "$(dirname "$REPO_ROOT/$tgt")"
      # Inline template (content embedded in OKF bundle)
      if [ -n "$inline_tmpl" ]; then
        echo "$inline_tmpl" > "$REPO_ROOT/$tgt"
        if [ "$subs" != "{}" ]; then
          node "$MIGRATE_BUNDLE" substitute "$REPO_ROOT/$tgt" "$subs"
        fi
        log_done "$action: inline template -> $tgt"
        return
      fi
      # File-based template resolution
      template_path=""
      if [ -n "$src" ]; then
        # Try source as relative path first, then as template name
        if [ -f "$REPO_ROOT/$src" ]; then
          template_path="$REPO_ROOT/$src"
        elif [ -f "$REPO_ROOT/specs/templates/${src##*/}" ]; then
          template_path="$REPO_ROOT/specs/templates/${src##*/}"
        fi
      fi
      if [ -z "$template_path" ] || [ ! -f "$template_path" ]; then
        log_skip "$action: template not found (src='$src')"
        SKIPPED+=("$action:$src"); return
      fi
      cp "$template_path" "$REPO_ROOT/$tgt"
      node "$MIGRATE_BUNDLE" substitute "$REPO_ROOT/$tgt" "$subs"
      log_done "$action: $src -> $tgt"
      ;;

    *)
      log_skip "$action: unknown transform type"
      SKIPPED+=("$action")
      ;;
  esac
}
