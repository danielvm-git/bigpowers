#!/usr/bin/env node
'use strict';
/*
 * Machine gate for ASD-STE100 Simplified Technical English.
 *
 * A deterministic regex pass over technical prose. It counts the violations a
 * machine can catch: sentence length, contractions, banned modals, perfect
 * tenses, "-ing" clauses, semicolons, Latin abbreviations, slop words, trailing
 * conditions, synonym rotation, and terminology drift. It adds two structural
 * checks the upstream STE skills omit: heading hierarchy and non-descriptive link
 * text. When Vale is on PATH and a `.vale.ini` lives up the tree, it defers the
 * style layer to Vale and keeps only the STE checks.
 *
 * Ceiling: this is a regex pass, not a grammar parser. It undercounts (no
 * passive-voice detection, no part-of-speech checks) and it can misread sentence
 * bounds in unusual markdown. Counts are comparable between two texts run through
 * the same version. They are not a compliance verdict. No tool can guarantee STE
 * compliance.
 *
 * Synthesis of two MIT sources:
 *   - ste_lint.py            AminBlg/SimpleEnglish        (11 STE checks, JSON mode)
 *   - check_docs.py          JuanMarchetto/doc-standards  (drift detector, Vale handoff)
 *
 * Usage:
 *   node ste-lint.js --self-test
 *   node ste-lint.js file.md                       # lint one file (exit 1 on error)
 *   node ste-lint.js path/                         # lint a tree of markdown
 *   node ste-lint.js file.md --json                # JSON report instead of line output
 *   node ste-lint.js file.md --type procedural     # procedural limit (20); default descriptive (25)
 *   cat text.md | node ste-lint.js -               # read from stdin
 *   node ste-lint.js file.md --no-vale             # force built-in style checks
 *
 * Exit code 1 on any error-level finding, else 0. Warnings never fail the gate.
 * No dependencies: the skill ships this file on its own.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// Unicode-aware atoms, so counts match the original Python `re` semantics.
const SP = '\\t\\n\\v\\f\\r \\x1c-\\x1f\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
const S = `[${SP}]`;
const W = '[\\p{L}\\p{N}_]';
const B = `(?:(?<=${W})(?!${W})|(?<!${W})(?=${W}))`;
const BOL = '(?<![^\\n])'; // multiline ^
const EOL = '(?![^\\n])'; // multiline $
const rx = (src, flags = '') => new RegExp(src, `u${flags}`);
const count = (re, text) => (text.match(re) || []).length;
const words = (s) => s.split(rx(`${S}+`)).filter(Boolean);
const trim = (s) => s.replace(rx(`^${S}+|${S}+$`, 'g'), '');

// --------------------------------------------------------------------------
// Rule constants (paraphrased from ASD-STE100 Issue 9, 2025-01-15)
// --------------------------------------------------------------------------

const LIMITS = { procedural: 20, descriptive: 25 };
const DEFAULT_TYPE = 'descriptive';
const LONG_SENTENCE_ERROR = 40; // hard error regardless of mode (prose, not a step)

// Approved modals: can, will, must. Banned: should, would, may, might, could.
const BANNED_MODALS = rx(`${B}(should|would|may|might|could)${B}`, 'gi');
const PERFECT = rx(`${B}(has|have|had)${S}+been${B}|${B}(has|have)${S}+${W}+ed${B}`, 'gi');
const PROGRESSIVE_PASSIVE = rx(`${B}(?:is|are|was|were)${S}+being${S}+${W}+(?:ed|en)?${B}`, 'gi');
const CONTRACTION = rx(`${B}${W}+(n't|'ll|'re|'ve|'d)${B}|${B}it's${B}|${B}you're${B}|${B}don't${B}`, 'gi');
// "-ing" clause used as a verb (Rule 3.5): ", making ...", ", allowing ..."
const ING_CLAUSE = rx(`,${S}*(mak|allow|enabl|ensur|highlight|creat|provid|offer|help|reduc|` +
  `improv|lead|caus|result)ing${B}`, 'gi');
const LATIN = rx(`${B}(e\\.g\\.|i\\.e\\.|etc\\.?)(?=[${SP},);]|$)`, 'gi');
const SLOP = rx(`${B}(simply|seamlessly|effortlessly|robust|leverag${W}*|utiliz${W}*|` +
  `comprehensive|powerful|blazingly|streamlin${W}*|facilitat${W}*|` +
  `performant|plethora|myriad|delve|crucial|pivotal)${B}`, 'gi');
// Condition at the wrong end of a sentence (Rule 5.4): "... if X."
const TRAILING_COND = rx(`${W}[^.!?\\n]{3,}${S}${B}(if|when)${B}${S}`, 'i');
const LEADING_COND = rx(`^(if|when)${B}`, 'i');

// Positional references break under retrieval: "as mentioned above".
const POSITIONAL_SRC = `${B}(?:as${S}+(?:mentioned|shown|described|noted)${S}+)?(?:above|below)${B}(?=[,.${SP})])`;
const POSITIONAL = rx(POSITIONAL_SRC, 'gi');
const POSITIONAL_ONE = rx(POSITIONAL_SRC, 'i');

// Terminology drift: 2+ synonyms each used 2+ times = drift.
const SYNONYM_SETS = [
  ['verify', 'check', 'confirm', 'ensure', 'make sure', 'validate'],
  ['cancel', 'abort', 'terminate'],
  ['remove', 'delete', 'erase'],
  ['display', 'show', 'render'],
  ['directory', 'folder'],
  ['parameter', 'argument', 'flag', 'option'],
];

// Markdown atoms.
const MD_LINK = rx(`\\[([^\\]]+)\\]\\(([^)#${SP}]+)(?:#[^)${SP}]*)?\\)`, 'g');
const HEADING = rx(`^(#{1,6})${S}+([^\\n]*)$`);
const CODE_FENCE = /^(```|~~~)/;

// --------------------------------------------------------------------------
// Text helpers
// --------------------------------------------------------------------------

/** Python str.splitlines(). */
function splitlines(text) {
  const lines = text.split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/);
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** Python round(): exact half-way values go to the even neighbour. */
function pyRound(x, nd) {
  const exact = Math.abs(x).toFixed(100); // exact decimal expansion of the double
  const dot = exact.indexOf('.');
  const tie = exact[dot + nd + 1] === '5' && /^0*$/.test(exact.slice(dot + nd + 2));
  if (!tie) return Number(x.toFixed(nd)); // toFixed rounds the exact value to nearest
  const kept = exact.slice(0, dot + nd + 1);
  const even = Number(kept[kept.length - 1]) % 2 === 0;
  const mag = even ? Number(kept) : Number((Number(kept) + 10 ** -nd).toFixed(nd));
  return x < 0 ? -mag : mag;
}

class PyFloat { constructor(v) { this.v = v; } }

/** Python json.dumps(obj, indent=2) with ensure_ascii and float repr. */
function pyJson(value, indent = '') {
  if (value instanceof PyFloat) return Number.isInteger(value.v) ? value.v.toFixed(1) : String(value.v);
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value).replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  }
  const inner = indent + '  ';
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    return '[\n' + value.map((v) => inner + pyJson(v, inner)).join(',\n') + '\n' + indent + ']';
  }
  const keys = Object.keys(value);
  if (!keys.length) return '{}';
  return '{\n' + keys.map((k) => `${inner}${pyJson(k)}: ${pyJson(value[k], inner)}`).join(',\n') + '\n' + indent + '}';
}

/** Read a file the way Python's text mode does (universal newlines). */
const readText = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');

// --------------------------------------------------------------------------
// Text cleaning
// --------------------------------------------------------------------------

/**
 * Remove markdown atoms that would distort word counts and word scans.
 * Order matters: strip images and links before bare URLs, or the closing
 * paren of a link gets eaten by the URL pass.
 */
function stripInline(text) {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`[^`\n]+`/g, 'CODESPAN')
    .replace(rx(`https?://[^${SP})]+`, 'g'), 'URL');
}

/** Strip fenced code blocks, headings, and tables before STE scans. */
function stripCode(text) {
  text = text.replace(/```[\s\S]*?```/g, ' ').replace(/~~~[\s\S]*?~~~/g, ' ');
  text = stripInline(text);
  text = text.replace(rx(`${BOL}#+${S}[^\\n]*${EOL}`, 'g'), ' '); // headings exempt (8.6)
  text = text.replace(rx(`${BOL}[|][^\\n]*${EOL}`, 'g'), ' '); // table rows exempt
  return text.replace(rx(`${BOL}${S}*([-*]|\\p{Nd}+\\.)${S}+`, 'g'), ''); // list markers
}

/** Split into sentences on terminal punctuation followed by a capital. */
function sentences(text) {
  return text.split(rx(`(?<=[.!?:])${S}+(?=[A-Z\`"'])`))
    .map(trim).filter((p) => words(p).length >= 2);
}

// --------------------------------------------------------------------------
// STE checks (file-level counts)
// --------------------------------------------------------------------------

/** Return per-violation counts for the STE checks on a cleaned body. */
function steCounts(body, textType) {
  const limit = LIMITS[textType];
  const sents = sentences(body);
  const lengths = sents.map((s) => words(s).length);
  const counts = {};
  counts.sentence_over_limit = lengths.filter((n) => n > limit).length;
  counts.contraction = count(CONTRACTION, body);
  counts.banned_modal = count(BANNED_MODALS, body);
  counts.perfect_tense = count(PERFECT, body);
  counts.progressive_passive = count(PROGRESSIVE_PASSIVE, body);
  counts.ing_clause = count(ING_CLAUSE, body);
  counts.semicolon = body.split(';').length - 1;
  counts.latin_abbrev = count(LATIN, body);
  counts.slop_word = count(SLOP, body);
  counts.trailing_condition = sents.filter((s) => TRAILING_COND.test(s) && !LEADING_COND.test(s)).length;
  counts.positional_reference = count(POSITIONAL, body);

  let rotation = 0;
  for (const set of SYNONYM_SETS) {
    const used = set.filter((w) => count(rx(`${B}${w}${B}`, 'gi'), body) >= 2);
    if (used.length >= 2) rotation += used.length - 1;
  }
  counts.synonym_rotation = rotation;

  const wordCount = Math.max(1, words(body).length);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return {
    type: textType,
    words: wordCount,
    sentences: sents.length,
    mean_sentence_words: new PyFloat(pyRound(lengths.reduce((a, b) => a + b, 0) / Math.max(1, lengths.length), 1)),
    longest_sentence_words: lengths.length ? Math.max(...lengths) : 0,
    violations: counts,
    violations_total: total,
    violations_per_100w: new PyFloat(pyRound((100.0 * total) / wordCount, 2)),
  };
}

// --------------------------------------------------------------------------
// Structural checks (line-level, file-aware) — from check_docs.py
// --------------------------------------------------------------------------

// Severity: "error" fails the gate; "warning" does not.
const POSITIONAL_FINDING = ['warning', 'positional reference breaks under retrieval; link to the section'];

/** Heading-hierarchy + link-text checks. Returns [line_no, level, msg] triples. */
function lintStructural(file, lines) {
  const findings = [];
  const levelsSeen = [];
  const headingsText = [];
  let inCode = false;
  let h1Count = 0;
  lines.forEach((raw, idx) => {
    const i = idx + 1;
    if (CODE_FENCE.test(trim(raw))) { inCode = !inCode; return; }
    if (inCode) return;
    const m = HEADING.exec(raw);
    if (m) {
      const level = m[1].length;
      const text = trim(m[2]);
      if (level === 1 && ++h1Count > 1) findings.push([i, 'error', 'multiple h1 headings on one page']);
      const prev = levelsSeen[levelsSeen.length - 1];
      if (levelsSeen.length && level > prev + 1) {
        findings.push([i, 'error', `skipped heading level (h${prev} -> h${level})`]);
      }
      levelsSeen.push(level);
      const low = text.toLowerCase();
      if (headingsText.includes(low)) findings.push([i, 'warning', `duplicate heading '${text}' (anchors collide)`]);
      headingsText.push(low);
      return;
    }
    for (const link of raw.matchAll(MD_LINK)) {
      const label = trim(link[1]).toLowerCase();
      const target = link[2];
      if (['here', 'this', 'link', 'this page'].includes(label)) {
        findings.push([i, 'error', `non-descriptive link text '${label}'`]);
      }
      if (!['http://', 'https://', 'mailto:', '/'].some((p) => target.startsWith(p)) &&
          !fs.existsSync(path.join(path.dirname(file), target))) {
        findings.push([i, 'error', `broken relative link '${target}'`]);
      }
    }
  });
  return findings;
}

// --------------------------------------------------------------------------
// Linter
// --------------------------------------------------------------------------

function onPath(cmd) {
  return (process.env.PATH || '').split(path.delimiter).some((dir) => {
    try { fs.accessSync(path.join(dir || '.', cmd), fs.constants.X_OK); return fs.statSync(path.join(dir || '.', cmd)).isFile(); } catch { return false; }
  });
}

class Linter {
  constructor(textType, useVale, style) {
    this.textType = textType;
    this.vale = useVale && onPath('vale');
    // Built-in style checks run only when Vale does not take the style layer.
    this.style = style && !this.vale;
    this.findings = [];
  }

  add(file, line, level, msg) { this.findings.push([file, line, level, msg]); }

  lintFile(file) {
    const rawText = readText(file);
    // --- STE checks on the cleaned body ---
    const rep = steCounts(stripCode(rawText), this.textType);
    for (const [key, n] of Object.entries(rep.violations)) {
      if (n <= 0) continue;
      this.add(file, 0, key === 'banned_modal' || key === 'contraction' ? 'error' : 'warning', `${key}: ${n}`);
    }
    // hard error on runaway sentences regardless of mode
    if (rep.longest_sentence_words > LONG_SENTENCE_ERROR) {
      this.add(file, 0, 'error', `sentence has ${rep.longest_sentence_words} words (hard limit ${LONG_SENTENCE_ERROR})`);
    }
    // --- Structural checks (heading hierarchy, link text) ---
    for (const [lineNo, level, msg] of lintStructural(file, splitlines(rawText))) this.add(file, lineNo, level, msg);
    // --- Built-in style layer (only when Vale is absent) ---
    if (this.style) {
      for (const sent of sentences(stripInline(rawText))) {
        if (POSITIONAL_ONE.test(sent)) this.add(file, 0, ...POSITIONAL_FINDING);
      }
    }
  }

  runVale(target) {
    let ini = null;
    for (let dir = target; ; dir = path.dirname(dir)) {
      if (fs.existsSync(path.join(dir, '.vale.ini'))) { ini = path.join(dir, '.vale.ini'); break; }
      if (path.dirname(dir) === dir) break;
    }
    if (ini === null) {
      // No config: fall back to built-in style checks.
      this.style = true;
      this.vale = false;
      return;
    }
    const r = spawnSync('vale', ['--output=line', target], { cwd: path.dirname(ini), encoding: 'utf8' });
    for (const line of splitlines(r.stdout || '')) console.log(line);
    if (r.status !== 0) this.findings.push([target, 0, 'error', 'vale reported errors (above)']);
  }
}

// --------------------------------------------------------------------------
// Self-test (used by the skill's `→ verify:` gate)
// --------------------------------------------------------------------------

const SLOP_FIXTURE = `Leveraging our robust retry mechanism, failed uploads are automatically
reattempted, ensuring data integrity is maintained throughout the entire process which has
been designed from the ground up to gracefully handle even the most challenging network
interruptions. You should verify your credentials; it's also worth checking the settings,
e.g. the timeout config. Contact support if the problem persists.`;

const CLEAN_FIXTURE = `The system retries a failed upload automatically. This process keeps the data correct.

If failures continue, make sure that your credentials are correct. If the problem continues, contact support.`;

// Genuine terminology drift: two synonyms (check, verify) each used twice.
const DRIFT_FIXTURE = `To check the build, run the test suite. Then verify the output log.
Check the exit code. Verify the result against the baseline.`;

/** Assert the linter catches what it must and clears what it should. */
function selfTest() {
  const slop = steCounts(stripCode(SLOP_FIXTURE), 'procedural');
  const clean = steCounts(stripCode(CLEAN_FIXTURE), 'procedural');
  const drift = steCounts(stripCode(DRIFT_FIXTURE), 'procedural');
  const v = slop.violations;
  for (const key of ['sentence_over_limit', 'banned_modal', 'contraction', 'perfect_tense', 'ing_clause',
    'semicolon', 'latin_abbrev', 'trailing_condition']) {
    assert(v[key] >= 1, `${key}: ${JSON.stringify(v)}`);
  }
  assert(v.slop_word >= 2, JSON.stringify(v));
  // The slop fixture mentions "verify" and "checking" only once each, so the
  // strict drift detector (2+ synonyms each used 2+ times) must stay silent.
  assert.strictEqual(v.synonym_rotation, 0, JSON.stringify(v));
  assert(drift.violations.synonym_rotation >= 1, JSON.stringify(drift.violations));
  assert.strictEqual(clean.violations_total, 0, JSON.stringify(clean.violations));

  // Structural: duplicate headings and a skipped level must flag.
  const struct = lintStructural('x', ['# Title', '## Sub', '#### Skipped', '#### Skipped', '']);
  assert(struct.some(([, , m]) => m.includes('skipped heading')), JSON.stringify(struct));
  assert(struct.some(([, , m]) => m.includes('duplicate heading')), JSON.stringify(struct));

  // Non-descriptive link text must flag as an error.
  const linkFindings = lintStructural('x', ['See [here](./x.md) for more.']);
  assert(linkFindings.some(([, lvl]) => lvl === 'error'), JSON.stringify(linkFindings));

  console.log(`self-test OK: ${slop.violations_total} violations in slop fixture, 0 in clean, structural checks pass`);
}

// --------------------------------------------------------------------------
// CLI
// --------------------------------------------------------------------------

/** Sorted *.md files under a directory, ordered like Python's sorted(Path.rglob()). */
function gatherFiles(target) {
  if (fs.statSync(target).isFile()) return [target];
  const out = [];
  const walk = (dir, rel) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full, [...rel, ent.name]);
      else if (ent.name.endsWith('.md') && fs.statSync(full, { throwIfNoEntry: false })?.isFile()) {
        out.push([[...rel, ent.name], full]);
      }
    }
  };
  walk(target, []);
  const cmp = (a, b) => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
    return a.length - b.length;
  };
  return out.sort((a, b) => cmp(a[0], b[0])).map(([, full]) => full);
}

const USAGE = 'usage: ste-lint.js [-h] [--type {descriptive,procedural}] [--json] [--no-vale] [--self-test] [target]';

function usageError(msg) {
  process.stderr.write(`${USAGE}\nste-lint.js: error: ${msg}\n`);
  return 2;
}

function parseArgs(argv) {
  const args = { target: null, type: DEFAULT_TYPE, json: false, noVale: false, selfTest: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') return { help: true };
    if (a === '--json') args.json = true;
    else if (a === '--no-vale') args.noVale = true;
    else if (a === '--self-test') args.selfTest = true;
    else if (a === '--type' || a.startsWith('--type=')) {
      const val = a === '--type' ? argv[++i] : a.slice(7);
      if (val === undefined) return { error: 'argument --type: expected one argument' };
      if (!(val in LIMITS)) return { error: `argument --type: invalid choice: '${val}' (choose from 'descriptive', 'procedural')` };
      args.type = val;
    } else if (a.startsWith('-') && a !== '-') return { error: `unrecognized arguments: ${a}` };
    else if (args.target === null) args.target = a;
    else return { error: `unrecognized arguments: ${a}` };
  }
  return args;
}

function main(argv) {
  const args = parseArgs(argv);
  if (args.help) { console.log(USAGE); return 0; }
  if (args.error) return usageError(args.error);
  if (args.selfTest) { selfTest(); return 0; }
  if (!args.target) return usageError('the following arguments are required: target');

  // stdin path
  if (args.target === '-') {
    const rep = steCounts(stripCode(fs.readFileSync(0, 'utf8').replace(/\r\n?/g, '\n')), args.type);
    console.log(pyJson(rep));
    return rep.violations_total === 0 ? 0 : 1;
  }

  let target = path.resolve(args.target);
  if (!fs.existsSync(target)) {
    process.stderr.write(`target not found: ${target}\n`);
    return 2;
  }
  target = fs.realpathSync(target);

  const files = gatherFiles(target);
  if (!files.length) { console.log(`no markdown files under ${target}`); return 0; }

  const linter = new Linter(args.type, !args.noVale, true);
  if (linter.vale && fs.statSync(target).isDirectory()) linter.runVale(target);
  for (const f of files) linter.lintFile(f);

  if (args.json) {
    console.log(pyJson({
      files: files.length,
      findings: linter.findings.map(([p, n, lvl, msg]) => ({ path: p, line: n, level: lvl, msg })),
    }));
  } else {
    for (const [p, line, level, msg] of linter.findings) console.log(`${line ? `${p}:${line}` : p}: [${level}] ${msg}`);
  }
  const errors = linter.findings.filter((f) => f[2] === 'error').length;
  const warnings = linter.findings.filter((f) => f[2] === 'warning').length;
  console.log(`\n${errors} error(s), ${warnings} warning(s) in ${files.length} file(s) ` +
    `[style layer: ${linter.vale ? 'vale' : 'built-in'}]`);
  return errors ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { steCounts, stripCode, stripInline, sentences, lintStructural, pyRound };
