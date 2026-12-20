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

function globToRegExp(glob) {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') { out += '(?:.*/)?'; i += 2; } else { out += '.*'; i += 1; }
    } else if (c === '*') out += '[^/]*';
    else if (c === '?') out += '[^/]';
    else out += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`);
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
    return { name: r.name || `rule-${i}`, tier: r.tier, matchers: r.paths.map((p) => globToRegExp(String(p))) };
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

function loadPolicyText(opts) {
  if (opts.policyRef) {
    const top = run('git', ['rev-parse', '--show-toplevel']).trim();
    const rel = path.relative(fs.realpathSync(top), fs.realpathSync(opts.config)).split(path.sep).join('/');
    return run('git', ['show', `${opts.policyRef}:${rel}`]);
  }
  try { return fs.readFileSync(opts.config, 'utf8'); } catch (e) {
    throw new ClassifyError(`cannot read policy ${opts.config}: ${e.code || e.message}`);
  }
}

function replay(opts, policy) {
  const listed = JSON.parse(run('gh', ['pr', 'list', '--state', 'merged', '--limit', String(opts.replay),
    '--json', 'number,title,mergedAt']));
  const prs = listed.map((pr) => {
    try {
      const files = filesFromPr(pr.number);
      const v = classifyFiles(files, policy, opts.maxFiles);
      return { number: pr.number, title: pr.title, mergedAt: pr.mergedAt, tier: v.tier, file_count: files.length,
        touches_guard: files.some((f) => GUARD_PATHS.test(f)),
        triggers: [...new Set(v.reasons.filter((r) => r.tier === v.tier).map((r) => r.rule))] };
    } catch (e) {
      return { number: pr.number, title: pr.title, mergedAt: pr.mergedAt, tier: 'high', file_count: 0,
        touches_guard: false, triggers: ['classify_error'], error: e.message };
    }
  });
  const distribution = { low: 0, medium: 0, high: 0 };
  prs.forEach((p) => { distribution[p.tier] += 1; });
  return { generated_at: new Date().toISOString(), count: prs.length, distribution, prs };
}

function parseArgs(argv) {
  const o = { maxFiles: DEFAULT_MAX_FILES, nul: false };
  const need = (i) => { if (i + 1 >= argv.length) usage(`${argv[i]} needs a value`); return argv[i + 1]; };
  for (let i = 0; i < argv.length; i++) {
    switch (argv[i]) {
      case '--repo-root': o.repoRoot = need(i); i++; break;
      case '--config': o.config = need(i); i++; break;
      case '--policy-ref': o.policyRef = need(i); i++; break;
      case '--max-files': o.maxFiles = Number(need(i)); i++; break;
      case '--files-from': if (need(i) !== '-') usage('--files-from reads stdin: use -'); o.mode = 'stdin'; i++; break;
      case '--null': o.nul = true; break;
      case '--range': o.mode = 'range'; o.range = need(i); i++; break;
      case '--pr': o.mode = 'pr'; o.pr = need(i); i++; break;
      case '--replay': o.mode = 'replay'; o.replay = Number(need(i)); i++; break;
      case '--out': o.out = need(i); i++; break;
      default: usage(`unknown argument ${argv[i]}`);
    }
  }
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
