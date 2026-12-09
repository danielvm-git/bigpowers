#!/usr/bin/env node
// story: e39s04
'use strict';
/*
 * Add cross-references from skill-graph.json into OKF concept files. Port of okf-add-references.py.
 *
 *   okf-add-references.js <skill-graph.json> <wiki-skills-dir>
 *   okf-add-references.js --fallback <wiki-skills-dir>     (no graph: every page belongs to skills-wiki)
 *
 * Skills named in a page's description are added in sorted order. The Python iterated a set, so the
 * order of those references changed from one run to the next.
 */

const fs = require('fs');
const path = require('path');
const { PY_WS, writeTextAtomic } = require('./lib/py-compat');

const EMPTY_REFS_RE = new RegExp(`references:[${PY_WS}]*\\[\\]`, 'g');
const DESCRIPTION_RE = new RegExp(`description:[${PY_WS}]*"([\\s\\S]*?)"`);
const FALLBACK_BLOCK = 'references:\n  - concept: skills-wiki\n    type: belongs_to';

const readText = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');

/** The *.md pages of a directory, hidden ones included (as pathlib's glob does). */
const wikiPages = (dir) => fs.readdirSync(dir)
  .filter((f) => f.endsWith('.md') && fs.statSync(path.join(dir, f)).isFile())
  .sort();

/** src -> [{concept, type}] for every edge between two known nodes. */
function graphReferences(graph) {
  const nodes = new Set((graph.nodes || []).map((n) => n.id || n.name).filter(Boolean));
  const refs = new Map();
  for (const edge of graph.edges || []) {
    const src = edge.from || edge.source;
    const tgt = edge.to || edge.target;
    const rel = edge.relationType || edge.relation || 'references';
    if (nodes.has(src) && nodes.has(tgt)) {
      if (!refs.has(src)) refs.set(src, []);
      refs.get(src).push({ concept: tgt, type: rel });
    }
  }
  return refs;
}

/** Skills named in `description` that the page does not already reference, in the order of `skillNames`. */
function mentionedSkills(description, name, found, skillNames) {
  const already = new Set(found.map((r) => r.concept));
  return skillNames.filter((skill) => skill !== name && description.includes(skill) && !already.has(skill));
}

/** The references of one page: its graph edges, then skills its description names, without duplicates. */
function pageReferences(name, content, refs, skillNames) {
  const found = [...(refs.get(name) || [])];
  const desc = DESCRIPTION_RE.exec(content);
  if (desc) for (const skill of mentionedSkills(desc[1], name, found, skillNames)) found.push({ concept: skill, type: 'references' });
  const seen = new Set();
  return found.filter((r) => {
    const key = `${r.concept}\0${r.type}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function addReferences(graphJson, wikiDir) {
  const refs = graphReferences(JSON.parse(fs.readFileSync(graphJson, 'utf8')));
  const pages = wikiPages(wikiDir);
  const skillNames = pages.map((f) => path.basename(f, '.md')).sort();
  for (const file of pages) {
    const name = path.basename(file, '.md');
    const content = readText(path.join(wikiDir, file));
    const unique = pageReferences(name, content, refs, skillNames);
    const block = unique.length
      ? `references:\n${unique.map((r) => `  - concept: ${r.concept}\n    type: ${r.type}`).join('\n')}`
      : FALLBACK_BLOCK;
    writeTextAtomic(path.join(wikiDir, file), content.replace(EMPTY_REFS_RE, () => block));
  }
  return pages.length;
}

function addFallbackReferences(wikiDir) {
  for (const file of wikiPages(wikiDir)) {
    const target = path.join(wikiDir, file);
    writeTextAtomic(target, readText(target).replace(EMPTY_REFS_RE, () => FALLBACK_BLOCK));
  }
}

function main(argv) {
  if (argv[0] === '--fallback') {
    addFallbackReferences(argv[1]);
    return;
  }
  const count = addReferences(argv[0], argv[1]);
  process.stderr.write(`  concepts with cross-references: ${count}\n`);
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { graphReferences, pageReferences, addReferences, addFallbackReferences };
