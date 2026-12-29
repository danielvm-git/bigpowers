#!/usr/bin/env bash
# story: e76
# story: BUG-2026-12-08-tier1-scripts-need-python
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || ROOT="$SCRIPT_DIR/.."

mkdir -p "$ROOT/allure-results"

node - "$SCRIPT_DIR/lib/bp-yaml.js" "$ROOT" <<'JS'
const fs = require('fs');
const path = require('path');
const { loadFile } = require(process.argv[2]);
const root = process.argv[3];
// The last release tag, when root is a git checkout (e95s05): release.version in release-plan.yaml lags it.
const { lastTagVersion } = require(path.join(path.dirname(process.argv[2]), 'cli-version.js'));
const out = path.join(root, 'allure-results');

/** Load a specs YAML file; a missing or unparsable file yields the fallback. */
function load(rel, fallback) {
  const file = path.join(root, 'specs', rel);
  if (!fs.existsSync(file)) return fallback;
  try {
    return loadFile(file) || fallback;
  } catch {
    return fallback;
  }
}
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (Number.isInteger(v) && typeof v === 'number' ? `${v}` : String(v));
const xmlAttr = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const tag = (name, attrs, selfClose) =>
  `<${name} ${Object.entries(attrs).map(([k, v]) => `${k}="${xmlAttr(v)}"`).join(' ')}${selfClose ? ' />' : '>'}`;

const execStatus = load('execution-status.yaml', {});
const releasePlan = load('release-plan.yaml', {});
const cycleTimes = load(path.join('metrics', 'cycle-times.yaml'), { stories: [] });
const bugsRegistry = load(path.join('bugs', 'registry.yaml'), { bugs: [] });

const ctLookup = {};
for (const ct of Array.isArray(cycleTimes.stories) ? cycleTimes.stories : []) {
  if (isObj(ct)) ctLookup[ct.id || ''] = ct;
}

// JUnit XML
const stories = isObj(execStatus.stories) ? execStatus.stories : {};
const storyIds = Object.keys(stories).sort();
const incomplete = storyIds.filter((id) => isObj(stories[id]) && stories[id].status !== 'done').length;
const xml = ["<?xml version='1.0' encoding='utf-8'?>",
  tag('testsuite', { name: 'bigpowers-epic-progress', tests: storyIds.length, failures: incomplete, errors: 0, skipped: 0 })];
for (const storyId of storyIds) {
  const story = stories[storyId];
  if (!isObj(story)) continue;
  const status = story.status ?? 'backlog';
  const risk = story.risk_max ?? 'none';
  const security = story.security_max ?? 'none';
  const ct = ctLookup[storyId] || {};
  const cycleMinutes = ct.cycle_minutes ?? 0;
  const seconds = cycleMinutes ? Math.round(cycleMinutes * 60 * 1000) / 1000 : 0;
  xml.push(`  ${tag('testcase', { classname: story.epic ?? 'unknown', name: `${storyId}: ${story.title ?? storyId}`, time: Number.isInteger(seconds) ? `${seconds}.0` : seconds })}`);
  xml.push('    <properties>');
  for (const [name, value] of [['risk', risk], ['security', security], ['bcps', story.bcps ?? 0], ['status', status],
    ['bcp_per_hour', ct.bcp_per_hour ?? 0], ['lead_time_minutes', cycleMinutes]]) {
    xml.push(`      ${tag('property', { name, value: str(value) }, true)}`);
  }
  xml.push('    </properties>');
  if (status !== 'done') {
    xml.push(`    ${tag('failure', { message: `Story ${storyId} is ${status} [risk=${risk}, security=${security}]`, type: 'StoryIncomplete' }, true)}`);
  }
  xml.push('  </testcase>');
}
xml.push('</testsuite>');
fs.writeFileSync(path.join(out, 'junit-results.xml'), `${xml.join('\n')}\n`);

// Categories JSON
const epics = isObj(execStatus.epics) ? execStatus.epics : {};
const categories = Object.keys(epics).sort()
  .filter((id) => isObj(epics[id]) && epics[id].status !== 'done')
  .map((id) => ({ name: `Epic: ${epics[id].title ?? id}`, matchedStatuses: ['failed'], messageRegex: `.*${id}:.*` }));
categories.push({ name: 'P0 Risk', matchedStatuses: ['failed'], messageRegex: '.*risk.*P0.*' });
categories.push({ name: 'Security Review', matchedStatuses: ['failed'], messageRegex: '.*security.*(?:medium|high).*' });
const bugList = Array.isArray(bugsRegistry.bugs) ? bugsRegistry.bugs : [];
const openBugs = bugList.filter((b) => isObj(b) && b.status != null && !['fixed', 'closed'].includes(b.status)).length;
if (openBugs > 0) categories.push({ name: 'Open Bugs', matchedStatuses: ['failed'], messageRegex: '.*Bug.*' });
fs.writeFileSync(path.join(out, 'categories.json'), JSON.stringify(categories, null, 2));

// Executor JSON
const release = isObj(releasePlan.release) ? releasePlan.release : {};
const devStatus = execStatus.development_status;
const executor = {
  name: 'bigpowers',
  type: 'bigpowers',
  buildName: lastTagVersion(root) ?? release.version ?? 'unknown',
  buildOrder: isObj(devStatus) || Array.isArray(devStatus) ? Object.keys(devStatus).length : 0,
};
fs.writeFileSync(path.join(out, 'executor.json'), JSON.stringify(executor, null, 2));

const epicsDone = Object.values(epics).filter((e) => isObj(e) && e.status === 'done').length;
console.log(`generate-allure-report: ${storyIds.length} stories, ${epicsDone}/${Object.keys(epics).length} epics done, ${bugList.length} bugs`);
console.log(`  -> ${out}/junit-results.xml`);
console.log(`  -> ${out}/categories.json`);
console.log(`  -> ${out}/executor.json`);
JS
