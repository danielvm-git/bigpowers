#!/usr/bin/env node
// story: BUG-001
'use strict';
/*
 * Reports stories whose done-ness differs between their epic.yaml (live or archived capsule)
 * and specs/execution-status.yaml `stories:`. Only done vs not-done counts: todo, backlog,
 * planned and blocked are all "not done", so vocabulary differences are not drift.
 * Usage: node scripts/lib/story-status-drift.js <specs_dir>   (exit 1 on drift)
 */
const fs = require('fs');
const path = require('path');
const { loadYaml } = require('./py-compat');

const SPECS = process.argv[2] || 'specs';
const isDone = (status) => status === 'done';

function capsuleEpicFiles(epicsDir) {
  const dirs = [epicsDir, path.join(epicsDir, 'archive')].filter((d) => fs.existsSync(d));
  return dirs.flatMap((d) => fs.readdirSync(d).map((n) => path.join(d, n, 'epic.yaml')))
    .filter((f) => fs.existsSync(f)).sort();
}

function findDrift(execStories, epicFile) {
  const doc = loadYaml(epicFile) || {};
  const stories = Array.isArray(doc.stories) ? doc.stories : [];
  return stories.filter((s) => s && execStories[s.id])
    .filter((s) => isDone(s.status) !== isDone(execStories[s.id].status))
    .map((s) => `${s.id}: epic.yaml '${s.status ?? ''}' vs execution-status '${execStories[s.id].status}' (${epicFile})`);
}

const exec = loadYaml(path.join(SPECS, 'execution-status.yaml')) || {};
const execStories = exec.stories && typeof exec.stories === 'object' ? exec.stories : {};
const drift = capsuleEpicFiles(path.join(SPECS, 'epics')).flatMap((f) => findDrift(execStories, f));

for (const line of drift) console.log(`FAIL: ${line}`);
if (drift.length) {
  console.log(`FAIL: ${drift.length} story status drift(s); execution-status.yaml is the source of truth`);
  process.exit(1);
}
console.log('PASS: story done-ness agrees between epic.yaml and execution-status.yaml');
