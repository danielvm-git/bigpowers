// story: e38s01
// story: BUG-2026-12-08-tier1-scripts-need-python
'use strict';
// trace-render — writes the traceability matrix JSON, TRACEABILITY_LATEST.md and the
// specs/codebase-wiki OKF bundle for scripts/lib/trace-stories.js.

const path = require('path');
const { pyDumps, isoNow, writeTextAtomic } = require('./py-compat');

const countConfidence = (matrixStories, level) =>
  matrixStories.reduce((n, s) => n + s.links.filter((l) => l.confidence === level).length, 0);

/** Highest link confidence of a story, or "none". */
function maxConfidence(links) {
  const confs = new Set(links.map((l) => l.confidence));
  return ['high', 'medium', 'low'].find((c) => confs.has(c)) || 'none';
}

const taggedCount = ({ stories, taggedSids }) => [...taggedSids].filter((sid) => stories.has(sid)).length;

function emitMatrixJson(file, facts) {
  const { stories, darkStories, orphanTags, staleTags, matrixStories } = facts;
  const matrix = {
    generated_at: isoNow(),
    matrix_version: '1.0',
    stories: matrixStories,
    summary: {
      total_stories: stories.size,
      tagged_stories: taggedCount(facts),
      dark_stories: darkStories, dark_count: darkStories.length,
      orphan_tags: orphanTags, orphan_count: orphanTags.length,
      stale_tags: staleTags, stale_count: staleTags.length,
      oracle_stats: {
        high: countConfidence(matrixStories, 'high'),
        medium: countConfidence(matrixStories, 'medium'),
        low: countConfidence(matrixStories, 'low'),
      },
    },
  };
  writeTextAtomic(file, pyDumps(matrix));
  return matrix;
}

function emitTraceMd(file, facts, matrix) {
  const { stories, darkStories, orphanTags, staleTags, matrixStories, storyStatus, pyStr, pySlice } = facts;
  const stats = matrix.summary.oracle_stats;
  const generated = new Date().toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
  const lines = ['# Traceability Matrix', '',
    `**Generated:** ${generated}`,
    `**Total stories:** ${stories.size}`,
    `**Tagged stories:** ${taggedCount(facts)}`,
    `**Dark stories:** ${darkStories.length}`,
    `**Orphan tags:** ${orphanTags.length}`,
    `**Stale tags:** ${staleTags.length}`,
    '', '## Oracle Stats', '',
    `- **High** (explicit tag): ${stats.high}`,
    `- **Medium** (file heuristic): ${stats.medium}`,
    `- **Low** (task reference): ${stats.low}`,
    '', '## Story Coverage', '',
    '| Story | Title | Epic | BCP | WSJF | Status | Links |',
    '|-------|-------|------|-----|------|--------|-------|'];
  for (const s of matrixStories) {
    lines.push(`| ${s.id} | ${pySlice(s.title, 60)} | ${s.epic_id} | ${pyStr(s.bcp)} | ${s.wsjf} | ${s.status} | ${s.link_count} |`);
  }
  lines.push('');
  if (darkStories.length) {
    lines.push('## Dark Stories (no code links)\n');
    for (const sid of darkStories) lines.push(`- **${sid}**: ${stories.get(sid)?.title ?? 'Unknown'} (status: ${storyStatus(sid)})`);
    lines.push('');
  }
  if (orphanTags.length) {
    lines.push('## Orphan Tags (tag in code, no matching story)\n', ...orphanTags.map((t) => `- \`${t}\``), '');
  }
  if (staleTags.length) {
    lines.push('## Stale Tags (story done, tag still in code)\n', ...staleTags.map((t) => `- \`${t}\``), '');
  }
  writeTextAtomic(file, lines.join('\n'));
}

function storyConcept(s, pyStr) {
  const lines = ['---', 'type: Story', `id: ${s.id}`, `epic: ${s.epic_id}`, `bcps: ${pyStr(s.bcp)}`,
    `wsjf: ${s.wsjf}`, `implementation_status: ${s.status}`,
    `coverage_status: ${s.link_count > 0 ? 'covered' : 'dark'}`, `confidence: ${maxConfidence(s.links)}`, 'links:'];
  for (const l of s.links) {
    lines.push(`  - file: ${l.file}`, `    line: ${l.line}`, `    confidence: ${l.confidence}`, `    method: ${l.method}`);
  }
  lines.push('---', '', `# ${s.id}: ${s.title}`, '',
    `**Epic:** ${s.epic_id} — ${s.epic_title ?? 'Unknown'}`,
    `**Status:** ${s.status}`,
    `**BCP:** ${pyStr(s.bcp)} | **WSJF:** ${s.wsjf}`, '');
  if (s.links.length) {
    lines.push('## Implemented In\n');
    for (const l of s.links) lines.push(`- \`${l.file}\` (line ${l.line}, confidence: ${l.confidence}, method: ${l.method})`);
  } else {
    lines.push('*No code links found — this is a dark story.*');
  }
  lines.push('');
  return lines.join('\n');
}

function emitOkfBundle(dir, { stories, matrixStories, pyStr, pySlice }) {
  const index = ['---', 'type: Index', `generated_at: ${isoNow()}`, `total_concepts: ${stories.size}`, '---', '',
    '# Codebase Wiki — Story Traceability', '',
    'Auto-generated OKF bundle from trace-stories.sh.', '',
    '| Story | Title | Confidence | Links |',
    '|-------|-------|------------|-------|'];
  for (const s of matrixStories) {
    index.push(`| [${s.id}](./${s.id}.md) | ${pySlice(s.title, 60)} | ${maxConfidence(s.links)} | ${s.link_count} |`);
  }
  index.push('');
  writeTextAtomic(path.join(dir, 'index.md'), index.join('\n'));
  for (const s of matrixStories) writeTextAtomic(path.join(dir, `${s.id}.md`), storyConcept(s, pyStr));
}

module.exports = { emitMatrixJson, emitTraceMd, emitOkfBundle };
