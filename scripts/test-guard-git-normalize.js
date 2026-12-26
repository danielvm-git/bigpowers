#!/usr/bin/env node
// story: BUG-2026-11-03-guard-git-flag-normalize BUG-2026-12-22-guard-normalize-probe-serial
// test-guard-git-normalize.js — the guard must judge git ARGV, not substrings (#184).
//
// Literal patterns miss `git -C repo <destructive>` and `reset -q --hard`: the
// destructive tokens survive, only their position changes. One fixture table
// pins four things:
//
//   (a) the shell hook (hooks/pre-tool-use.sh) reaches the expected verdict
//   (b) the TS extension reaches the same verdict, through evaluateBashCall(),
//       the function the tool_call handler calls, so protected-branch and commit
//       rules are compared too, not only the destructive-argv table
//   (c) the two agree with each other on every row
//   (d) the rules that share the hook (commits, protected branch, JSON
//       envelopes, the pi/OMP fallback) still behave
//
// Both sides run with GIT_BIGPOWERS_LAND stripped: land mode disables the
// protected-branch block, so an inherited value would let a developer's shell
// turn a red gate green (BUG-2026-11-03-guard-normalize-parity-vacuous).
//
// Both sides also run in a throwaway repo checked out on the row's `branch:`
// (default: a feature branch): protected-branch rules answer differently on
// `main` (BUG-2026-11-03-guard-normalize-branch-context). Every repo has a `sub/` folder and a
// `feat/known` branch, and reaches `../main-repo` (on main) and `../feat-repo` (on a feature branch).
//
// Usage: node scripts/test-guard-git-normalize.js

'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { loadYaml } = require('./lib/py-compat.js');

const ROOT = path.resolve(__dirname, '..');
process.chdir(ROOT);
const FIXTURE = 'specs/verifications/fixtures/guard-git-normalize.yaml';
const DEFAULT_BRANCH = 'fix/guard-git-normalize';
const HOOK = path.join(ROOT, 'hooks/pre-tool-use.sh');
const PI_HOOK = path.join(ROOT, 'hooks/pre/bash.sh');

const ENV = { ...process.env };
delete ENV.GIT_BIGPOWERS_LAND;

let pass = 0;
let fail = 0;
const ok = (m) => { pass++; console.log(`  PASS: ${m}`); };
const bad = (m) => { fail++; console.log(`  FAIL: ${m}`); };

function git(repo, ...args) {
  const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
}

/** A throwaway repo on `branch`, so the hook resolves that branch as HEAD. */
function makeRepo(root, branch, name = `repo-${fs.readdirSync(root).length}`) {
  const repo = path.join(root, name);
  spawnSync('git', ['init', '-q', '-b', 'main', repo], { encoding: 'utf8' });
  git(repo, 'config', 'user.email', 'fixture@example.com');
  git(repo, 'config', 'user.name', 'fixture');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'init');
  git(repo, 'branch', 'feat/known');
  fs.mkdirSync(path.join(repo, 'sub'));
  if (branch !== 'main') git(repo, 'checkout', '-q', '-b', branch);
  return repo;
}

function runHook(hook, command, cwd, extraEnv = {}) {
  return spawnSync('bash', [hook], {
    input: JSON.stringify({ command }), encoding: 'utf8',
    env: { ...ENV, ...extraEnv }, cwd,
  });
}

// The secret gate runs behind the guard in the same hook, and blocks a commit whose folder it cannot
// read (test-secret-hook.sh covers that). The rows judge the guard, so that block is not its verdict.
const SECRET_GATE_ONLY = /secret scan could not run/;

/** Run a program without blocking, so the rows can run side by side: the guards only read the repository. */
function runAsync(program, args, input, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { env: ENV, cwd });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.stdin.on('error', () => {});
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
    child.stdin.end(input);
  });
}

const runHookAsync = (hook, command, cwd) => runAsync('bash', [hook], JSON.stringify({ command }), cwd);

const WORKERS = Math.max(2, os.cpus().length);

/** `items.map(fn)` for an async `fn`, with one call running per CPU. */
async function pool(items, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  return out;
}

/** The TS verdict of every row. The probe judges its rows one by one and starts git for each, so the
 *  rows are dealt out to one probe per CPU. Throws when a probe fails or skips a row. */
async function probeVerdicts(rows) {
  const verdicts = new Array(rows.length);
  await pool(Array.from({ length: WORKERS }, (_, shard) => shard), async (shard) => {
    const mine = rows.map((_, i) => i).filter((i) => i % WORKERS === shard);
    const run = await runAsync('node', ['scripts/omp-guard-probe.ts'], JSON.stringify(mine.map((i) => rows[i])), ROOT);
    if (run.status !== 0) throw new Error(run.stderr.trim().split('\n').pop().slice(0, 300) || 'no stderr');
    const got = JSON.parse(run.stdout.trim().split('\n').pop());
    if (got.length !== mine.length) throw new Error(`${got.length} verdicts for ${mine.length} rows`);
    mine.forEach((row, i) => { verdicts[row] = got[i]; });
  });
  return verdicts;
}

console.log('=== test-guard-git-normalize.js ===');
if (!fs.existsSync(FIXTURE)) {
  bad(`fixture missing: ${FIXTURE}`);
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(1);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-norm-'));
async function main() {
try {
  const cases = loadYaml(FIXTURE).cases;
  // Two neighbours every row can reach with a relative path: one on main, one on a feature branch.
  makeRepo(tmp, 'main', 'main-repo');
  makeRepo(tmp, 'feat/other', 'feat-repo');
  const repos = {};
  const rows = cases.map((c) => {
    const branch = c.branch || DEFAULT_BRANCH;
    repos[branch] = repos[branch] || makeRepo(tmp, branch);
    return { command: c.command, branch, cwd: repos[branch] };
  });

  // (b) the TS extension, through the probe.
  let ts = null;
  try { ts = await probeVerdicts(rows); } catch (error) { bad(`TS probe failed: ${error.message}`); }
  if (ts) {
    let shellFails = 0, tsFails = 0, disagree = 0, piFails = 0, piRows = 0;
    const shellRuns = await pool(rows, ({ command, branch }) => runHookAsync(HOOK, command, repos[branch]));
    // The pi/OMP fallback has no commit-subject or footer rules; it must match every feature-branch row.
    const piRuns = await pool(rows, ({ command, branch }) => (branch === DEFAULT_BRANCH ? runHookAsync(PI_HOOK, command, repos[branch]) : null));
    cases.forEach((c, i) => {
      const { command, branch } = rows[i];
      const run = shellRuns[i];
      const shell = run.status === 2 && !SECRET_GATE_ONLY.test(run.stdout + run.stderr) ? 'block' : 'allow';
      if (shell !== c.verdict) { shellFails++; console.log(`  SHELL_FAIL expected=${c.verdict} got=${shell} :: ${command}`); }
      if (ts[i] !== c.verdict) { tsFails++; console.log(`  TS_FAIL expected=${c.verdict} got=${ts[i]} :: ${command}`); }
      if (shell !== ts[i]) { disagree++; console.log(`  PARITY_FAIL shell=${shell} ts=${ts[i]} :: ${command}`); }
      if (branch === DEFAULT_BRANCH) {
        piRows++;
        const out = piRuns[i].stdout;
        const pi = /"decision":"block"/.test(out) && !SECRET_GATE_ONLY.test(out) ? 'block' : 'allow';
        if (pi !== c.verdict) { piFails++; console.log(`  PI_FAIL expected=${c.verdict} got=${pi} :: ${command}`); }
      }
    });
    const n = cases.length;
    shellFails === 0 ? ok(`(a) shell hook matches all ${n} fixture rows`) : bad(`(a) shell hook missed ${shellFails} of ${n} rows (see above)`);
    tsFails === 0 ? ok(`(b) TS extension matches all ${n} fixture rows`) : bad(`(b) TS extension missed ${tsFails} of ${n} rows (see above)`);
    disagree === 0 ? ok(`(c) shell and TS agree on all ${n} rows`) : bad(`(c) shell and TS disagree on ${disagree} of ${n} rows (see above)`);
    piFails === 0 ? ok(`(e) pi fallback hook matches all ${piRows} feature-branch rows`) : bad(`(e) pi fallback hook missed ${piFails} of ${piRows} rows (see above)`);
  }

  // (d) the rules that share this hook must keep working.
  const feature = makeRepo(tmp, DEFAULT_BRANCH);
  const adjacent = (name, want, command) => {
    const rc = runHook(HOOK, command, feature).status;
    if (rc !== want) bad(`(d) ${name}: rc=${rc} (want ${want}) — ${command}`);
  };
  const FOOTER = ['Co-authored', 'by: agent <agent@example.com>'].join('-');
  adjacent('plain status allowed', 0, 'git status');
  adjacent('conventional commit allowed', 0, 'git commit -m "fix(scope): subject"');
  adjacent('feature push allowed', 0, 'git push origin feature/x');
  adjacent('non-conventional commit blocked', 2, 'git commit -m "bad message"');
  const heredoc = (subject) => `git commit -m "$(cat <<'EOF'\n${subject}\n\nbody\nEOF\n)"`;
  adjacent('heredoc commit subject allowed', 0, heredoc('fix(scope): subject'));
  adjacent('non-conventional heredoc subject blocked', 2, heredoc('bad message'));
  adjacent('heredoc subject over 72 characters blocked', 2, heredoc(`fix: ${'x'.repeat(80)}`));
  adjacent('attribution footer in second -m blocked', 2, `git commit -m "fix(scope): subject" -m "${FOOTER}"`);
  adjacent('attribution mention in prose still allowed', 0, 'git commit -m "fix(scope): see the Co-authored-by policy"');

  const gem = runHook(HOOK, 'git reset --hard', ROOT, { GIT_GUARDRAILS_MODE: 'gemini' });
  if (!/"decision": *"deny"/.test(gem.stdout + gem.stderr)) {
    bad(`(d) gemini mode must emit deny JSON, got: ${(gem.stdout + gem.stderr).slice(0, 120)}`);
  }
  const pi = runHook(PI_HOOK, 'git reset --hard', ROOT);
  if (!/"decision":"block"/.test(pi.stdout + pi.stderr)) {
    bad(`(d) pi/OMP fallback must emit block JSON, got: ${(pi.stdout + pi.stderr).slice(0, 120)}`);
  }
  if (spawnSync('bash', ['-n', 'hooks/pre/bash.sh']).status !== 0) bad('(d) hooks/pre/bash.sh must parse');
  if (!fs.readFileSync('hooks/pre/bash.sh', 'utf8').includes('classify_git_argv')) {
    bad('(d) pi/OMP fallback must use the normalized classifier');
  }
  if (fail === 0) ok('(d) adjacent rules: commits, pushes, gemini JSON, pi fallback');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
}

main().catch((error) => { console.error(error); process.exit(1); });
