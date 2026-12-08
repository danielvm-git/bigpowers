#!/usr/bin/env node
// story: BUG-2026-07-26-story-verify-never-executed
// story: BUG-2026-12-08-tier1-scripts-need-python
'use strict';
/*
 * Emit executable story-level verify directives from epic capsules.
 *
 * Tier-2 half of the verify arc (GH #106). Tier 1 is SKILL.md -> verify:, run by
 * run-skill-verify.sh. This walks specs/epics/*\/epic.yaml plus any
 * *-tasks.yaml siblings and prints one TSV record per story that declares a
 * verify command:
 *
 *     <story_id>\t<source_path>\t<status>\t<verify_command>
 *
 * Newlines inside a folded/literal YAML block are collapsed to single spaces so
 * each record stays on one line for the bash caller.
 */

const fs = require('fs');
const path = require('path');
const { loadFile } = require('./bp-yaml');

const UNKNOWN_STATUS = 'unknown';
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Collapse a multi-line YAML scalar into one whitespace-normalized line. */
const flatten = (command) => String(command).split(/\s+/).filter(Boolean).join(' ');

/** [id, source, status, verify] for each story declaring a verify. */
function storyRecords(stories, sourcePath) {
  return (Array.isArray(stories) ? stories : [])
    .filter((s) => isObj(s) && s.verify && s.id)
    .map((s) => [String(s.id), sourcePath, String(s.status || UNKNOWN_STATUS), flatten(s.verify)]);
}

/** Parse a YAML file, naming the offending path on failure. */
function loadYaml(file) {
  try {
    return loadFile(file);
  } catch (err) {
    process.stderr.write(`extract-story-verify: cannot parse ${file}: ${err.message}\n`
      + '  Expected valid YAML; fix the capsule before running the gate.\n');
    process.exit(1);
  }
}

/** Verify records from a *-tasks.yaml, which nests under `tasks:`. */
function tasksRecords(tasksPath) {
  const doc = loadYaml(tasksPath);
  if (!isObj(doc)) return [];
  const storyId = doc.story || doc.id;
  const records = storyRecords(doc.stories, tasksPath);
  for (const task of Array.isArray(doc.tasks) ? doc.tasks : []) {
    if (!isObj(task) || !task.verify) continue;
    const taskId = task.id || storyId;
    if (!taskId) continue;
    records.push([String(taskId), tasksPath, String(task.status || doc.status || UNKNOWN_STATUS), flatten(task.verify)]);
  }
  return records;
}

/** Files in each non-hidden capsule dir under specs/epics whose name passes `match`, path-sorted. */
function capsuleFiles(repoRoot, match) {
  const epics = path.join(repoRoot, 'specs', 'epics');
  if (!fs.existsSync(epics)) return [];
  return fs.readdirSync(epics, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .flatMap((d) => fs.readdirSync(path.join(epics, d.name))
      .filter((name) => !name.startsWith('.') && match(name))
      .map((name) => path.join(epics, d.name, name)))
    .filter((p) => fs.statSync(p).isFile())
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function collectRecords(repoRoot) {
  const records = [];
  for (const epicPath of capsuleFiles(repoRoot, (n) => n === 'epic.yaml')) {
    const doc = loadYaml(epicPath);
    if (isObj(doc)) records.push(...storyRecords(doc.stories, epicPath));
  }
  for (const tasksPath of capsuleFiles(repoRoot, (n) => n.endsWith('-tasks.yaml'))) {
    records.push(...tasksRecords(tasksPath));
  }
  return records;
}

module.exports = { collectRecords, flatten };

if (require.main === module) {
  const repoRoot = process.argv[2] || '.';
  const lines = collectRecords(repoRoot).map(([id, src, status, verify]) =>
    [id, path.relative(repoRoot, src), status, verify].join('\t'));
  if (lines.length) process.stdout.write(`${lines.join('\n')}\n`);
}
