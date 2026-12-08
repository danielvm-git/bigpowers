#!/usr/bin/env node
// story: e38s01
// story: BUG-2026-12-08-tier1-scripts-need-python
'use strict';
/*
 * Deterministic spec-to-code coverage matrix builder (Node port of trace-stories.py).
 *
 * Parses release-plan.yaml + execution-status.yaml, scans the repo for story tags,
 * builds an oracle-tiered coverage matrix, emits JSON + markdown + OKF wiki.
 *
 * Usage (from scripts/trace-stories.sh):
 *   node scripts/lib/trace-stories.js <repo_root> <matrix_json> <trace_md> <okf_dir> <strict> <mode>
 *
 * Oracle tiers: Tier 1 explicit tag (high), Tier 2 file heuristic (medium), Tier 3 task ref (low).
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadYaml, pyStr, toFloat, pySuffix, pyStem, pySlice } = require('./py-compat');
const { emitMatrixJson, emitTraceMd, emitOkfBundle } = require('./trace-render');

const [ROOT, MATRIX_JSON, TRACE_MD, OKF_DIR, STRICT_ARG] = process.argv.slice(2);
const STRICT = Number(STRICT_ARG || 0);
const UNIMPLEMENTED = new Set(['backlog', 'todo', 'planned']);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const exists = (p) => fs.existsSync(p);

function readYaml(file) {
  try {
    return loadYaml(file);
  } catch (err) {
    process.stderr.write(`trace-stories.js: ERROR parsing ${file}: ${err.message}\n`);
    process.exit(1);
  }
}

// --- 1. Story inventory from release-plan.yaml and its capsules
const release = readYaml(path.join(ROOT, 'specs', 'release-plan.yaml'));
const execStatus = readYaml(path.join(ROOT, 'specs', 'execution-status.yaml'));
// Story status lives under `stories:`; `development_status:` only holds phase metadata.
const devStatus = isObj(execStatus.stories) ? execStatus.stories : {};

const stories = new Map();
const unresolvedCapsules = [];
function addStories(doc, epic) {
  for (const s of Array.isArray(doc.stories) ? doc.stories : []) {
    if (!isObj(s)) continue;
    const sid = s.id ?? '';
    stories.set(sid, {
      id: sid, title: s.title ?? '', epic_id: epic.id ?? '', epic_title: epic.title ?? '',
      bcp: s.bcp ?? 0, wsjf: toFloat(epic.wsjf ?? 0), description: s.description ?? '',
    });
  }
}
for (const epic of Array.isArray(release.epics) ? release.epics : []) {
  if (!isObj(epic)) continue;
  const eid = epic.id ?? '';
  const capsuleDir = epic.capsule_dir ?? '';
  if (capsuleDir) {
    let capsule = path.join(ROOT, 'specs', capsuleDir, 'epic.yaml');
    // land-branch.sh moves finished capsules to specs/epics/archive/; release-plan keeps the old path.
    const archived = path.join(ROOT, 'specs', 'epics', 'archive', path.basename(capsuleDir), 'epic.yaml');
    if (!exists(capsule) && exists(archived)) capsule = archived;
    if (!exists(capsule) && eid) unresolvedCapsules.push(`${eid}:${capsuleDir}`);
    if (exists(capsule)) addStories(readYaml(capsule), epic);
  }
  const fileKey = epic.file ?? '';
  if (fileKey && !capsuleDir) {
    const legacy = path.join(ROOT, 'specs', fileKey);
    if (!exists(legacy) && eid) unresolvedCapsules.push(`${eid}:${fileKey}`);
    if (exists(legacy)) addStories(readYaml(legacy), epic);
  }
}

// --- 2. Scan files git would track (tracked + untracked-not-ignored) for story tags
const EXCLUDE_DIRS = new Set(['.git', 'node_modules', '.cursor', '.gemini', '.pi', '.venv', 'venv', '.tox',
  '__pycache__', 'site-packages', '.mypy_cache', '.pytest_cache', '.ruff_cache']);
const EXCLUDE_PREFIXES = ['specs/archive/', 'specs/codebase-wiki/'];
const TAG_SUFFIXES = new Set(['.md', '.sh', '.py', '.js', '.ts', '.yaml', '.yml']);
const TAG_RE = /story:\s*(e\d{2}s\d{2})/g;
const isFile = (rel) => { try { return fs.statSync(path.join(ROOT, rel)).isFile(); } catch { return false; } };
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function walkFiles(dir, rel = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => byCodePoint(a.name, b.name)).flatMap((e) => {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) return EXCLUDE_DIRS.has(e.name) || e.name === '.claude' ? [] : walkFiles(path.join(dir, e.name), r);
    return [r];
  });
}
function listRepoFiles() {
  try {
    const out = execFileSync('git', ['-C', ROOT, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'],
      { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    return [...new Set(out.split('\0').filter((p) => p && isFile(p)))].sort(byCodePoint);
  } catch {
    return walkFiles(ROOT);
  }
}
const isExcluded = (rel) => rel.split('/').some((p) => EXCLUDE_DIRS.has(p)) || EXCLUDE_PREFIXES.some((x) => rel.startsWith(x));

const repoFiles = listRepoFiles();
const tagIndex = new Map();
const taggedSids = new Set();
let tagHits = 0;
for (const rel of repoFiles) {
  if (!TAG_SUFFIXES.has(pySuffix(rel)) || rel.split('/')[0] === '.git') continue;
  let text;
  try { text = fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch { continue; }
  text.split('\n').forEach((line, i) => {
    const sids = [...line.matchAll(TAG_RE)].map((m) => m[1]);
    if (!sids.length) return;
    const sid = sids[sids.length - 1]; // last tag on a line wins
    tagHits += 1;
    taggedSids.add(sid);
    if (!tagIndex.has(sid)) tagIndex.set(sid, []);
    tagIndex.get(sid).push({ file: rel, line: i + 1 });
  });
}
if (!tagHits) process.stderr.write(`trace-stories.js: tag scan found no matches (ROOT=${ROOT})\n`);

// --- 3. Oracle tiers
const allFiles = repoFiles.filter((rel) => !isExcluded(rel));
const slugify = (text) => String(text).toLowerCase().replace(/[^a-zA-Z0-9\s-]/g, '').trim().replace(/\s+/g, '-');

function heuristicMatch(title, file) {
  const words = slugify(title).split('-');
  const fname = pyStem(file).toLowerCase();
  let sig = words.filter((w) => w.length > 2);
  if (sig.length < 2) sig = words;
  return sig.filter((w) => fname.includes(w)).length >= Math.min(2, sig.length);
}

/**
 * *tasks.yaml under specs/epics: a directory's files, then its subdirectories, each by name.
 * (Python's rglob used raw filesystem order, so its task-reference order was not stable.)
 */
function taskYamls(dir) {
  if (!exists(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => byCodePoint(a.name, b.name));
  return [
    ...entries.filter((e) => !e.isDirectory() && e.name.endsWith('tasks.yaml')).map((e) => path.join(dir, e.name)),
    ...entries.filter((e) => e.isDirectory()).flatMap((e) => taskYamls(path.join(dir, e.name))),
  ];
}
const taskFiles = taskYamls(path.join(ROOT, 'specs', 'epics')).map((file) => {
  try { return { rel: path.relative(ROOT, file), text: fs.readFileSync(file, 'utf8') }; } catch { return null; }
}).filter(Boolean);

function storyStatus(sid) {
  const entry = devStatus[sid];
  if (isObj(entry)) return entry.status ?? 'backlog';
  return typeof entry === 'string' ? entry : 'backlog';
}

const matrixStories = [];
const darkStories = [];
for (const sid of [...stories.keys()].sort(byCodePoint)) {
  const info = stories.get(sid);
  const status = storyStatus(sid);
  const links = (tagIndex.get(sid) || []).map((t) => ({ file: t.file, line: t.line, confidence: 'high', method: 'explicit_tag' }));
  for (const file of allFiles) {
    if (heuristicMatch(info.title, file) && !links.some((l) => l.file === file)) {
      links.push({ file, line: 0, confidence: 'medium', method: 'file_heuristic' });
    }
  }
  for (const t of taskFiles) {
    if (t.text.includes(sid) && !links.some((l) => l.file === t.rel)) {
      links.push({ file: t.rel, line: 0, confidence: 'low', method: 'task_reference' });
    }
  }
  matrixStories.push({ id: sid, title: info.title, epic_id: info.epic_id, epic_title: info.epic_title,
    bcp: info.bcp, wsjf: info.wsjf, status, links, link_count: links.length });
  if (!links.length && status !== 'backlog') darkStories.push(sid);
}
const sortedTags = [...taggedSids].sort(byCodePoint);
const orphanTags = sortedTags.filter((sid) => !stories.has(sid));
const staleTags = sortedTags.filter((sid) => stories.has(sid) && storyStatus(sid) === 'done');

// --- 4. Emit
const facts = { stories, taggedSids, darkStories, orphanTags, staleTags, matrixStories, storyStatus, pyStr, pySlice };
const matrix = emitMatrixJson(MATRIX_JSON, facts);
emitTraceMd(TRACE_MD, facts, matrix);
emitOkfBundle(OKF_DIR, facts);

// --- 5. Strict mode
if (STRICT) {
  // Anti-vacuity floor: every capsule release-plan.yaml declares must resolve (live or archived).
  if (unresolvedCapsules.length) {
    process.stderr.write(`trace-stories.js: STRICT FAIL — declared capsules did not resolve (live or archived): ${unresolvedCapsules.join(', ')}\n`);
    process.exit(2);
  }
  if (!stories.size) {
    process.stderr.write('trace-stories.js: STRICT FAIL — the matrix resolved 0 stories; release-plan.yaml and its capsules produced nothing to verify\n');
    process.exit(2);
  }
  const wsjfSorted = [...new Set(matrixStories.map((s) => Number(s.wsjf)))].sort((a, b) => b - a);
  const cutoff = Math.max(0, Math.floor(wsjfSorted.length / 4) - 1);
  const p0 = cutoff < wsjfSorted.length ? wsjfSorted[cutoff] : 0;
  // Only stories expected to have code: backlog/todo/planned are skipped.
  const uncovered = matrixStories
    .filter((s) => Number(s.wsjf) >= p0 && !s.links.length && !UNIMPLEMENTED.has(s.status)).map((s) => s.id);
  if (uncovered.length) {
    process.stderr.write(`trace-stories.sh: STRICT FAIL — P0 stories with 0% coverage: ${uncovered.join(', ')}\n`);
    process.exit(2);
  }
}
