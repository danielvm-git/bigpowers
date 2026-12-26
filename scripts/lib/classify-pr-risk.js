#!/usr/bin/env node
// story: e94s01
'use strict';
/*
 * classify-pr-risk — merge tier from changed paths, failing closed.
 * Engine for scripts/classify-pr-risk.sh. The policy lives in specs/risk-paths.yaml.
 *
 * Reason for depth: git and gh return file names, which are attacker-controlled text. Keeping the
 * retrieval, the glob matching and the verdict in one process with argument arrays (no shell) is
 * what lets a hostile name stay data.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const yaml = require('js-yaml');

const RANK = { low: 0, medium: 1, high: 2 };
const DEFAULT_MAX_FILES = 3000;
const GUARD_PATHS = /^(hooks\/|\.github\/workflows\/)/;

class ClassifyError extends Error {}

/** A glob as an anchored RegExp; `flags` is '' or 'i' (a rule with ignore_case: true). */
function globToRegExp(glob, flags = '') {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') { out += '(?:.*/)?'; i += 2; } else { out += '.*'; i += 1; }
    } else if (c === '*') out += '[^/]*';
    else if (c === '?') out += '[^/]';
    else out += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`, flags);
}

function compilePolicy(text) {
  let doc;
  try { doc = yaml.load(text); } catch (e) { throw new ClassifyError(`policy does not parse: ${e.message}`); }
  if (!doc || typeof doc !== 'object') throw new ClassifyError('policy is empty');
  if (doc.default !== 'high') throw new ClassifyError('policy default must be high');
  if (!Array.isArray(doc.rules) || doc.rules.length === 0) throw new ClassifyError('policy has no rules');
  const rules = doc.rules.map((r, i) => {
    if (!r || !(r.tier in RANK) || !Array.isArray(r.paths) || r.paths.length === 0) {
      throw new ClassifyError(`policy rule ${i} needs a tier (low|medium|high) and paths`);
    }
    if (r.ignore_case !== undefined && typeof r.ignore_case !== 'boolean') {
      throw new ClassifyError(`policy rule ${i}: ignore_case must be true or false`);
    }
    // ignore_case: a case-insensitive file system (macOS) serves claude.md as CLAUDE.md.
    const flags = r.ignore_case ? 'i' : '';
    return { name: r.name || `rule-${i}`, tier: r.tier, matchers: r.paths.map((p) => globToRegExp(String(p), flags)) };
  });
  const ignore = (doc.ignore || []).map((p) => globToRegExp(String(p)));
  return { rules, ignore };
}

// A clean path is relative, forward-slashed, with no empty, "." or ".." segment and no control byte.
function cleanPath(p) {
  if (typeof p !== 'string' || p === '' || p.startsWith('/')) return null;
  if (/[\0\n\r]/.test(p)) return null;
  const segments = p.split('/');
  return segments.some((s) => s === '' || s === '.' || s === '..') ? null : p;
}

function classifyFiles(files, policy, maxFiles = DEFAULT_MAX_FILES) {
  const reasons = [];
  const ignored = [];
  const truncated = files.length >= maxFiles;
  if (files.length === 0) reasons.push({ file: null, rule: 'no_files', tier: 'high' });
  if (truncated) reasons.push({ file: null, rule: 'truncated', tier: 'high' });
  for (const raw of new Set(files)) {
    const file = cleanPath(raw);
    if (file === null) { reasons.push({ file: raw, rule: 'unnormalized_path', tier: 'high' }); continue; }
    if (policy.ignore.some((re) => re.test(file))) { ignored.push(file); continue; }
    const rule = policy.rules.find((r) => r.matchers.some((re) => re.test(file)));
    reasons.push(rule ? { file, rule: rule.name, tier: rule.tier } : { file, rule: 'default', tier: 'high' });
  }
  const tier = reasons.reduce((top, r) => (RANK[r.tier] > RANK[top] ? r.tier : top), 'low');
  return { tier, reasons, ignored, truncated };
}

function run(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    throw new ClassifyError(`${cmd} ${args[0]} failed: ${(e.stderr || e.message).toString().trim().split('\n')[0]}`);
  }
}

function filesFromRange(range) {
  const out = run('git', ['diff', '--name-only', '-z', '--no-renames', range]);
  return out.split('\0').filter((s, i, a) => !(s === '' && i === a.length - 1));
}

function filesFromPr(number) {
  if (!/^[0-9]+$/.test(String(number))) throw new ClassifyError(`not a PR number: ${number}`);
  const out = run('gh', ['api', `repos/{owner}/{repo}/pulls/${number}/files`, '--paginate',
    '--jq', '.[] | {f: .filename, p: .previous_filename}']);
  const files = [];
  for (const line of out.split('\n')) {
    if (!line.trim()) continue;
    const { f, p } = JSON.parse(line);
    files.push(f);
    if (p) files.push(p);
  }
  return files;
}

function readStdin(nul) {
  const text = fs.readFileSync(0, 'utf8');
  const parts = text.split(nul ? '\0' : '\n');
  if (parts.length && parts[parts.length - 1] === '') parts.pop();
  return parts;
}

/** realpath of the nearest existing ancestor, with the missing tail appended. */
function realpathLoose(p) {
  const tail = [];
  let current = path.resolve(p);
  while (!fs.existsSync(current)) {
    tail.unshift(path.basename(current));
    current = path.dirname(current);
  }
  return path.join(fs.realpathSync(current), ...tail);
}

function loadPolicyText(opts) {
  if (opts.policyRef) {
    const top = fs.realpathSync(run('git', ['rev-parse', '--show-toplevel']).trim());
    // The policy file, or its whole directory, may be absent from the working tree: it is read
    // from a ref, so resolve the nearest ancestor that exists.
    const rel = path.relative(top, realpathLoose(opts.config)).split(path.sep).join('/');
    return run('git', ['show', `${opts.policyRef}:${rel}`]);
  }
  try { return fs.readFileSync(opts.config, 'utf8'); } catch (e) {
    throw new ClassifyError(`cannot read policy ${opts.config}: ${e.code || e.message}`);
  }
}

function replayEntry(pr, policy, maxFiles) {
  const base = { number: pr.number, title: pr.title, mergedAt: pr.mergedAt };
  try {
    const files = filesFromPr(pr.number);
    const v = classifyFiles(files, policy, maxFiles);
    const triggers = [...new Set(v.reasons.filter((r) => r.tier === v.tier).map((r) => r.rule))];
    return { ...base, tier: v.tier, file_count: files.length, touches_guard: files.some((f) => GUARD_PATHS.test(f)), triggers };
  } catch (e) {
    return { ...base, tier: 'high', file_count: 0, touches_guard: false, triggers: ['classify_error'], error: e.message };
  }
}

function replay(opts, policy) {
  const listed = JSON.parse(run('gh', ['pr', 'list', '--state', 'merged', '--limit', String(opts.replay),
    '--json', 'number,title,mergedAt']));
  const prs = listed.map((pr) => replayEntry(pr, policy, opts.maxFiles));
  const distribution = { low: 0, medium: 0, high: 0 };
  prs.forEach((p) => { distribution[p.tier] += 1; });
  return { generated_at: new Date().toISOString(), count: prs.length, distribution, prs };
}

const FLAGS = {
  '--repo-root': (o, v) => { o.repoRoot = v; },
  '--config': (o, v) => { o.config = v; },
  '--policy-ref': (o, v) => { o.policyRef = v; },
  '--max-files': (o, v) => { o.maxFiles = Number(v); },
  '--files-from': (o, v) => { if (v !== '-') usage('--files-from reads stdin: use -'); o.mode = 'stdin'; },
  '--range': (o, v) => { o.mode = 'range'; o.range = v; },
  '--pr': (o, v) => { o.mode = 'pr'; o.pr = v; },
  '--replay': (o, v) => { o.mode = 'replay'; o.replay = Number(v); },
  '--out': (o, v) => { o.out = v; },
};

function parseArgs(argv) {
  const o = { maxFiles: DEFAULT_MAX_FILES, nul: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--null') { o.nul = true; continue; }
    if (!FLAGS[argv[i]]) usage(`unknown argument ${argv[i]}`);
    if (i + 1 >= argv.length) usage(`${argv[i]} needs a value`);
    FLAGS[argv[i]](o, argv[++i]);
  }
  return finishOptions(o);
}

function finishOptions(o) {
  if (!o.mode) usage('choose --files-from -, --range, --pr or --replay');
  if (!Number.isInteger(o.maxFiles) || o.maxFiles < 1) usage('--max-files must be a positive integer');
  o.config = o.config || path.join(o.repoRoot || path.resolve(__dirname, '../..'), 'specs/risk-paths.yaml');
  return o;
}

function usage(msg) {
  process.stderr.write(`classify-pr-risk: ${msg}\nSee the header of scripts/classify-pr-risk.sh.\n`);
  process.exit(2);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  try {
    const policy = compilePolicy(loadPolicyText(opts));
    if (opts.mode === 'replay') {
      const result = replay(opts, policy);
      const text = `${JSON.stringify(result, null, 2)}\n`;
      if (opts.out) fs.writeFileSync(opts.out, text); else process.stdout.write(text);
      return;
    }
    const files = opts.mode === 'stdin' ? readStdin(opts.nul)
      : opts.mode === 'range' ? filesFromRange(opts.range) : filesFromPr(opts.pr);
    process.stdout.write(`${JSON.stringify(classifyFiles(files, policy, opts.maxFiles))}\n`);
  } catch (e) {
    const detail = e instanceof ClassifyError ? e.message : `unexpected: ${e.message}`;
    process.stdout.write(`${JSON.stringify({ tier: 'high', reasons: [{ file: null, rule: 'classify_error', tier: 'high', detail }],
      ignored: [], truncated: false })}\n`);
    process.exit(1);
  }
}

if (require.main === module) main();
module.exports = { classifyFiles, compilePolicy, cleanPath, globToRegExp };
