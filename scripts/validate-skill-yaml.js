#!/usr/bin/env node
// story: BUG-2026-08-06-pi-drops-skills-frontmatter
// story: BUG-2026-11-06-pi-frontmatter-html-comments
// story: BUG-2026-07-18-setup-pyyaml-missing
'use strict';
/*
 * Validate YAML frontmatter in SKILL.md files (sources + generated .pi/skills). Port of
 * validate-skill-yaml.py. Run from the repo root.
 *
 *   R1  the file starts with the frontmatter delimiter '---' at byte 0. pi (dist/utils/frontmatter.js)
 *       and the Agent Skills spec need it first, or pi drops the skill as "description is required".
 *   R2  the frontmatter parses as YAML.
 *   R3  the description does not embed 'model: sonnet' as literal text.
 *   R4  no HTML comment inside the frontmatter. `<!-- ... -->` is not a YAML comment: the parser reads
 *       it as a mapping key, so two of them repeat the key and the block fails to parse. Only `#` is legal.
 *   R5  no duplicate top-level key. PyYAML accepted duplicates (last wins) while pi's `yaml` package
 *       throws, so R2 alone could not see this class of defect (issue #207).
 *
 *   R6  a top-level `effort:` holds a value Claude Code accepts. bigpowers' own tier lives in
 *       metadata.bigpowers-effort (ADR-0009).
 *
 *   R7  only Agent Skills keys and the host keys bigpowers projects may stand at the top level
 *       (ADR-0009). `disable-model-invocation` is for retired-name stubs only.
 *
 * R4 and R5 are plain structural checks that describe the exact failure pi reports.
 * Exits 1 on any failure. Called by the sync-skills.sh post-generation guard.
 */

const fs = require('fs');
const path = require('path');
const { yaml } = require('./lib/bp-yaml');
const { pyStrip } = require('./lib/py-compat');

const SKILL_ROOTS = ['skills', '.pi/skills'];
const HOST_EFFORT = new Set(['low', 'medium', 'high', 'xhigh', 'max']);
// story: e91s04. `model` and `effort` stay until the Claude plugin projects them (e97).
const ALLOWED_KEYS = new Set(['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools', 'model', 'effort']);
const TOP_LEVEL_KEY = /^([A-Za-z0-9_][A-Za-z0-9_.-]*):/;

const loadYaml = (text) => yaml.load(text, { schema: yaml.CORE_SCHEMA });
const readText = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');

/** R4/R5: defects that break the host parsers. Returns problem strings, empty when clean. */
function structureFailures(frontmatter) {
  const problems = [];
  const seen = new Map();
  frontmatter.split('\n').forEach((line, i) => {
    const lineno = i + 2;
    if (pyStrip(line).startsWith('<!--')) {
      problems.push(`R4 HTML comment inside frontmatter at line ${lineno} (use '# story: eNNsNN'); pi reads it as a mapping key`);
      return;
    }
    const match = TOP_LEVEL_KEY.exec(line);
    if (!match) return;
    const key = match[1];
    if (seen.has(key)) {
      problems.push(`R5 duplicate frontmatter key '${key}' at line ${lineno} (first seen at line ${seen.get(key)}); pi throws 'Map keys must be unique'`);
      return;
    }
    seen.set(key, lineno);
  });
  return problems;
}

/** The text between the first two '---' delimiters, or null when there are fewer than two. */
function frontmatterOf(content) {
  const close = content.indexOf('---', 3);
  return close === -1 ? null : content.slice(3, close);
}

function validateTree(root) {
  const res = { passed: [], delimiter: [], parse: [], semantic: [], structure: [] };
  if (!fs.existsSync(root)) return res;
  const files = fs.readdirSync(root)
    .map((d) => path.join(root, d, 'SKILL.md'))
    .filter((p) => fs.existsSync(p))
    .sort();

  for (const file of files) {
    const skill = path.basename(path.dirname(file));
    const content = readText(file);

    if (!content.startsWith('---')) {
      res.delimiter.push([skill, "file must start with '---' (story tags belong inside the frontmatter block or below it)"]);
      continue;
    }
    const frontmatter = frontmatterOf(content);
    if (frontmatter === null) {
      res.parse.push([skill, 'missing frontmatter delimiters']);
      continue;
    }
    const structural = structureFailures(frontmatter);
    if (structural.length) {
      res.structure.push([skill, structural]);
      continue;
    }
    let data;
    try {
      data = loadYaml(frontmatter);
    } catch (err) {
      res.parse.push([skill, String(err.message).split('\n')[0]]);
      continue;
    }
    if (data === null || data === undefined) {
      res.parse.push([skill, 'empty frontmatter']);
      continue;
    }
    if (typeof data !== 'object' || Array.isArray(data)) {
      res.parse.push([skill, 'frontmatter is not a mapping']);
      continue;
    }
    if (typeof data.description === 'string' && data.description.includes('model: sonnet')) {
      res.semantic.push(skill);
    }
    if (data.effort !== undefined && !HOST_EFFORT.has(data.effort)) {
      res.structure.push([skill, [`R6 effort: '${data.effort}' is not a host value (low, medium, high, xhigh, max); put the bigpowers tier in metadata.bigpowers-effort`]]);
      continue;
    }
    // Rendered copies may carry disable-model-invocation; a source may only on a retired-name stub.
    const stubOrCopy = root !== 'skills' || String(data.description).startsWith('TOMBSTONE');
    const unknown = Object.keys(data).filter((k) => !ALLOWED_KEYS.has(k) && !(stubOrCopy && k === 'disable-model-invocation'));
    if (unknown.length) {
      res.structure.push([skill, [`R7 frontmatter key(s) not in the allowlist: ${unknown.join(', ')}; bigpowers data goes under metadata: (ADR-0009)`]]);
      continue;
    }
    res.passed.push(skill);
  }
  return res;
}

function main() {
  const all = { passed: [], delimiter: [], parse: [], semantic: [], structure: [] };
  const out = [];
  for (const root of SKILL_ROOTS) {
    const r = validateTree(root);
    for (const k of Object.keys(all)) all[k].push(...r[k]);
    const total = Object.values(r).reduce((n, list) => n + list.length, 0);
    out.push(`[${root}] SKILL.md files: ${total} — parse OK: ${r.passed.length}`);
  }
  const n = { d: all.delimiter.length, p: all.parse.length, s: all.semantic.length, st: all.structure.length };
  out.push('',
    `Total SKILL.md files: ${all.passed.length + n.d + n.p + n.s + n.st}`,
    `Parse OK: ${all.passed.length}`,
    `Delimiter FAIL (must start with '---'): ${n.d}`,
    `Parse FAIL: ${n.p}`,
    `Semantic issues (model in desc): ${n.s}`,
    `Structure FAIL (R4 HTML comment / R5 duplicate key / R6 effort value / R7 unknown key): ${n.st}`,
    '');

  if (n.d) out.push("=== DELIMITER FAILURES (file does not start with '---') ===", ...all.delimiter.map(([s, e]) => `  ${s}: ${e}`), '');
  if (n.p) out.push('=== PARSE FAILURES ===', ...all.parse.map(([s, e]) => `  ${s}: ${e}`), '');
  if (n.s) out.push('=== SEMANTIC ISSUES (model embedded in description) ===', ...[...all.semantic].sort().map((s) => `  ${s}`), '');
  if (n.st) out.push('=== STRUCTURE FAILURES (a host would drop or misread the skill) ===', ...all.structure.flatMap(([s, ps]) => ps.map((p) => `  ${s}: ${p}`)), '');

  const failed = n.d + n.p + n.s + n.st;
  if (failed) {
    out.push(`FAIL: ${failed} issues (${n.d} delimiter + ${n.p} parse + ${n.s} semantic + ${n.st} structure)`);
  } else {
    out.push('PASS: all SKILL.md YAML frontmatter valid (sources + .pi/skills)');
  }
  process.stdout.write(`${out.join('\n')}\n`);
  process.exit(failed ? 1 : 0);
}

if (require.main === module) main();

module.exports = { structureFailures, frontmatterOf, validateTree };
