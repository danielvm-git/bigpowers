#!/usr/bin/env node
'use strict';
/*
 * Rebuild specs/bugs/registry.yaml and one OKF concept bundle per bug from the BUG-*.md front matter.
 * Was an inline Python heredoc in sync-bugs-registry.sh.   Usage: sync-bugs-registry.js <bugs-dir>
 * The registry and the bundles are generated: edit the BUG-*.md file, then run sync-bugs-registry.sh.
 */

const fs = require('fs');
const path = require('path');
const { pyStrip, pySplitlines, writeTextAtomic } = require('./py-compat');

const OPTIONAL = ['files_changed', 'approach', 'risk_level', 'commit_message'];
const readText = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
const unquote = (s) => s.replace(/^"+|"+$/g, '').replace(/^'+|'+$/g, '');

/** The registry entry of one BUG-*.md file, or null when it has no front matter. */
function parseBug(file) {
  const text = readText(file);
  if (!text.startsWith('---')) return null;
  const end = text.indexOf('---', 3);
  if (end < 0) return null;
  const data = {};
  for (const line of pySplitlines(text.slice(3, end))) {
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    data[pyStrip(line.slice(0, colon))] = unquote(pyStrip(line.slice(colon + 1)));
  }
  const stem = path.basename(file, '.md');
  const get = (key, dflt) => (data[key] === undefined ? dflt : data[key]);
  const entry = {
    id: data.bug_id || stem,
    status: get('status', 'open'),
    severity: get('severity', 'medium'),
    scope: get('scope', 'general'),
    title: get('title', stem),
    file: `bugs/${path.basename(file)}`,
  };
  for (const opt of OPTIONAL) if (data[opt]) entry[opt] = data[opt];
  return entry;
}

function registryYaml(entries) {
  const lines = ['# AUTO-GENERATED — sync-bugs-registry.sh', 'bugs:'];
  for (const e of entries) {
    lines.push(`  - id: ${e.id}`, `    status: ${e.status}`, `    severity: ${e.severity}`, `    scope: ${e.scope}`,
      `    title: "${e.title.replace(/"/g, '')}"`, `    file: ${e.file}`);
    for (const opt of OPTIONAL) if (e[opt]) lines.push(`    ${opt}: "${e[opt].replace(/"/g, "'")}"`);
  }
  lines.push('');
  return lines.join('\n');
}

function okfBundle(e) {
  const title = e.title.replace(/"/g, "'");
  return `---
okf_kind: concept
okf_version: "0.1"
type: Bug
id: "${e.id}"
title: "${title}"
category: bug
tier: extended
severity: ${e.severity}
status: ${e.status}
generator: scripts/sync-bugs-registry.sh
references:
    - specs/bugs/${e.id}.md
---

# ${title}

**Bug:** ${e.id} | **Severity:** ${e.severity} | **Status:** ${e.status} | **Scope:** ${e.scope}
**Tier:** extended

See \`specs/bugs/${e.id}.md\` for full investigation and fix details.
`;
}

function main(argv) {
  const bugsDir = argv[0];
  const files = fs.readdirSync(bugsDir)
    .filter((f) => f.startsWith('BUG-') && f.endsWith('.md') && !f.includes('.okf'))
    .sort();
  const entries = files.map((f) => parseBug(path.join(bugsDir, f))).filter(Boolean);

  const out = path.join(bugsDir, 'registry.yaml');
  writeTextAtomic(out, registryYaml(entries));
  process.stdout.write(`sync-bugs-registry: ${entries.length} bugs -> ${out}\n`);

  for (const e of entries) writeTextAtomic(path.join(bugsDir, `${e.id}.okf.md`), okfBundle(e));
  process.stdout.write(`sync-bugs-registry: ${entries.length} OKF concept bundles -> ${bugsDir}/\n`);
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { parseBug, registryYaml, okfBundle };
