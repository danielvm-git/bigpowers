#!/usr/bin/env bash
# story: e39s02
# story: BUG-2026-12-08-tier1-scripts-need-python
# Validate that no agent lock in specs/agent-locks.yaml is >24h old.
set -euo pipefail

LOCK_FILE="specs/agent-locks.yaml"
if [ ! -f "$LOCK_FILE" ]; then
  echo "No agent-locks.yaml — skipping stale-lock check"
  exit 0
fi

node "$(dirname "${BASH_SOURCE[0]}")/lib/bp-yaml.js" json "$LOCK_FILE" | node -e '
const d = JSON.parse(require("fs").readFileSync(0, "utf8") || "{}");
if (!d || !Array.isArray(d.locks)) { console.log("No locks to validate"); process.exit(0); }
const stale = [];
for (const lock of d.locks) {
  let at = String(lock.locked_at || "1970-01-01T00:00:00Z");
  if (!/(Z|[+-]\d\d:?\d\d)$/.test(at)) at += "Z"; // naive timestamps are UTC
  const hours = (Date.now() - Date.parse(at)) / 3600000;
  if (hours > 24) stale.push(`${lock.story_id}: locked by ${lock.locked_by || "?"} for ${hours.toFixed(1)}h`);
}
if (stale.length) {
  console.log("::warning::Stale locks found (>24h):");
  for (const s of stale) console.log(`  ${s}`);
} else {
  console.log("No stale locks");
}
' 2>&1
