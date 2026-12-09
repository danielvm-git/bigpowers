#!/usr/bin/env node
// story: e53s01
'use strict';
/*
 * check-skill-links — fail on machine-absolute paths or dangling relative links in skill docs.
 * Scans skills/**\/SKILL.md and .pi/skills/**\/SKILL.md. Port of check-skill-links.py.
 * Run: node scripts/check-skill-links.js  (exit 1 with a report on failure)
 *
 * .cursor/rules/ and .gemini/extensions/ are left out on purpose. Those trees are generated from the
 * SKILL.md sources by sync-skills.sh and are not published to npm, so a dangling link there is a
 * rendering gap, not a source defect.
 */

const fs = require('fs');
const path = require('path');
const { linkRe, EXTERNAL_RE, MACHINE_PATH_RE, stripCodeSpans, normpath } = require('./lib/link-utils');
const { pyStrip, pySplitlines, pySlice } = require('./lib/py-compat');

const readText = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');

function resolveRepoRoot() {
  const candidate = path.dirname(__dirname); // scripts/ -> repo root
  return fs.existsSync(path.join(candidate, 'skills')) ? candidate : process.cwd();
}

/** Files in `dir` ending in `ext`, sorted, hidden files skipped (what glob's `*` matches). */
function globFiles(dir, ext) {
  try {
    return fs.readdirSync(dir)
      .filter((f) => f.endsWith(ext) && !f.startsWith('.') && fs.statSync(path.join(dir, f)).isFile())
      .sort()
      .map((f) => path.join(dir, f));
  } catch { return []; }
}

function checkFileLinks(smd, root) {
  const rel = path.relative(root, smd);
  const text = readText(smd);
  const problems = [];

  // Machine paths: raw text, line by line, so the report can name the line.
  pySplitlines(text).forEach((line, i) => {
    if (MACHINE_PATH_RE.test(line)) problems.push(`${rel}:${i + 1}: machine-absolute path: ${pySlice(pyStrip(line), 100)}`);
  });

  // Links: on the shadow (code spans blanked), so example paths in code do not count.
  for (const m of stripCodeSpans(text).matchAll(linkRe())) {
    const target = m[2].split('#')[0];
    if (!target || EXTERNAL_RE.test(target) || target.startsWith('#') || target.startsWith('/')) continue;
    if (!fs.existsSync(normpath(path.join(path.dirname(smd), target)))) problems.push(`${rel}: dangling link -> ${target}`);
  }
  return problems;
}

/** Machine-absolute path scan for non-Markdown sources (scripts, hooks). */
function checkMachinePaths(file, root) {
  const rel = path.relative(root, file);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(file));
  } catch { return []; }
  const problems = [];
  pySplitlines(text.replace(/\r\n?/g, '\n')).forEach((line, i) => {
    const stripped = pyStrip(line);
    // A line that names the pattern (the definition in lib/link-utils.js) is not itself a violation.
    if (line.includes('MACHINE_PATH_RE') || stripped.startsWith('#')) return;
    if (MACHINE_PATH_RE.test(line)) problems.push(`${rel}:${i + 1}: machine-absolute path: ${pySlice(stripped, 100)}`);
  });
  return problems;
}

function check(root) {
  const problems = [];
  for (const tree of ['skills', path.join('.pi', 'skills')]) {
    const base = path.join(root, tree);
    const skills = fs.existsSync(base)
      ? fs.readdirSync(base).map((d) => path.join(base, d, 'SKILL.md')).filter((p) => fs.existsSync(p)).sort()
      : [];
    for (const smd of skills) problems.push(...checkFileLinks(smd, root));
  }
  // scripts/ was once unscanned, which let a hardcoded home-directory path ship while this gate said OK.
  for (const [dir, ext] of [['scripts', '.sh'], ['scripts/lib', '.sh'], ['scripts/adapters', '.sh'], ['.', '.sh'], ['.', '.py']]) {
    for (const src of globFiles(path.join(root, dir), ext)) problems.push(...checkMachinePaths(src, root));
  }
  return problems;
}

function main() {
  const problems = check(resolveRepoRoot());
  if (problems.length) {
    process.stdout.write(`check-skill-links: ${problems.length} problem(s):\n${problems.map((p) => `  ${p}`).join('\n')}\n`);
    process.exit(1);
  }
  process.stdout.write('check-skill-links: OK — no machine paths or dangling links\n');
}

if (require.main === module) main();

module.exports = { check, checkFileLinks, checkMachinePaths };
