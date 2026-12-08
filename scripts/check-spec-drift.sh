#!/usr/bin/env bash
# story: e39s03
# story: BUG-2026-12-08-tier1-scripts-need-python
# Compare spec-file mtimes against implementing source-file mtimes,
# mark suspect links, write to specs/drift-report.json
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
TRACE_MATRIX="$REPO_ROOT/specs/traceability-matrix.json"
DRIFT_REPORT="$REPO_ROOT/specs/drift-report.json"

drift_show_help() {
  cat <<EOF
Usage: $(basename "$0") [OPTION]

Compare spec/story mtimes vs implementing file mtimes to detect drift.
Output: specs/drift-report.json with suspect and broken links.

Options:
  --help    Show this help and exit
EOF
}

if [ "$#" -eq 1 ] && [ "$1" = "--help" ]; then
  drift_show_help
  exit 0
fi

if [ ! -f "$TRACE_MATRIX" ]; then
  echo "[ERROR] Traceability matrix not found: $TRACE_MATRIX" >&2
  echo "[ERROR] Run scripts/trace-stories.sh first" >&2
  exit 1
fi

node - "$TRACE_MATRIX" "$DRIFT_REPORT" "$REPO_ROOT" <<'JS'
const fs = require('fs');
const path = require('path');
const [matrixFile, reportFile, repoRoot] = process.argv.slice(2);
const matrix = JSON.parse(fs.readFileSync(matrixFile, 'utf8'));
const mtime = (p) => fs.statSync(p).mtimeMs / 1000;

const drift = {
  meta: {
    generated_by: 'scripts/check-spec-drift.sh',
    source: 'specs/traceability-matrix.json',
    timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  },
  suspect_links: [],
  broken_links: [],
  summary: { suspect: 0, broken: 0, ok: 0 },
};
const broken = (entry) => { drift.broken_links.push({ ...entry, severity: 'broken' }); drift.summary.broken += 1; };

const stories = matrix.stories || [];
if (!Array.isArray(stories)) throw new Error('stories must be a list');

for (const entry of stories) {
  const storyId = entry.id || '';
  const specPath = entry.spec_path || '';
  const links = entry.links || [];
  if (!links.length) { broken({ story_id: storyId, reason: 'no trace links' }); continue; }
  const implFiles = links.map((l) => l.file).filter(Boolean);
  if (!implFiles.length) { broken({ story_id: storyId, reason: 'no implementing files in trace links' }); continue; }

  const suspectFiles = [];
  for (const implFile of implFiles) {
    const implFull = path.isAbsolute(implFile) ? implFile : path.join(repoRoot, implFile);
    if (!fs.existsSync(implFull)) {
      broken({ story_id: storyId, spec: specPath, file: implFile, reason: 'implementing file does not exist' });
      continue;
    }
    if (!specPath || !fs.existsSync(specPath)) continue;
    const implMtime = mtime(implFull);
    const specMtime = mtime(specPath);
    if (implMtime > specMtime) {
      suspectFiles.push({ file: implFile, impl_mtime: implMtime, spec_mtime: specMtime, age_seconds: implMtime - specMtime });
    }
  }
  if (suspectFiles.length) {
    drift.suspect_links.push({ story_id: storyId, spec: specPath, files: suspectFiles });
    drift.summary.suspect += 1;
  } else {
    drift.summary.ok += 1;
  }
}

const tmp = `${reportFile}.${process.pid}.tmp`;
fs.writeFileSync(tmp, JSON.stringify(drift, null, 2));
fs.renameSync(tmp, reportFile);
console.log(`OK: ${drift.summary.ok} clean, ${drift.summary.suspect} suspect, ${drift.summary.broken} broken`);
JS
