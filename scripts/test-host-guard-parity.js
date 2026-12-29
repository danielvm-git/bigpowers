#!/usr/bin/env node
// story: e95s01
// Runner of scripts/test-host-guard-parity.sh. Every guard runs from a copy outside this repository,
// as a user project has it, and must reach the verdict of hooks/pre-tool-use.sh on every fixture row.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { loadYaml } = require('./lib/py-compat.js');

const ROOT = path.resolve(__dirname, '..');
const FIXTURE = path.join(ROOT, 'specs/verifications/fixtures/host-guard-parity.yaml');
const FEATURE = 'feat/parity';

const BASE_ENV = { ...process.env };
delete BASE_ENV.GIT_BIGPOWERS_LAND;
delete BASE_ENV.BIGPOWERS_HOME;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'host-guard-'));

/** Copies `rel` alone into a folder outside the repository. */
function copy(rel) {
  const to = path.join(tmp, 'copies', rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(path.join(ROOT, rel), to);
  return to;
}

function run(program, args, input, { cwd, env }) {
  return new Promise((resolve) => {
    const child = spawn(program, args, { cwd, env });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.stdin.on('error', () => {});
    child.on('error', (error) => resolve({ status: -1, stdout, stderr: String(error) }));
    child.on('close', (status) => resolve({ status, stdout, stderr }));
    child.stdin.end(input);
  });
}

/** Verdict of a guard that prints a JSON block line, or nothing to allow. */
function jsonVerdict(r, key = 'decision', blocked = 'block') {
  if (r.status !== 0) return `error(exit ${r.status}: ${r.stderr.trim().slice(0, 200)})`;
  if (!r.stdout.trim()) return 'allow';
  const out = JSON.parse(r.stdout.trim().split('\n').pop());
  if (out[key] === blocked) return 'block';
  return out[key] === 'allow' ? 'allow' : `error(${r.stdout.trim().slice(0, 200)})`;
}

function exitVerdict(r) {
  if (r.status === 2) return 'block';
  return r.status === 0 ? 'allow' : `error(exit ${r.status}: ${r.stderr.trim().slice(0, 200)})`;
}

/** A shell template fed the payload of its host. */
function shellHost(name, rel, payload, verdict = jsonVerdict, extraEnv = {}) {
  const file = copy(rel);
  return {
    name,
    judge: async (command, opts) => verdict(await run('bash', [file], JSON.stringify(payload(command, opts.cwd)),
      { cwd: opts.cwd, env: { ...opts.env, ...extraEnv } })),
  };
}

const TS_DRIVER = `
  const [file, command, cwd] = process.argv.slice(2);
  const handlers = [];
  const plugin = await import(require('url').pathToFileURL(file).href);
  plugin.register({ registerHook: (event, fn) => handlers.push([event, fn]) });
  const before = handlers.find(([event]) => event === 'tool.execute.before')[1];
  console.log(JSON.stringify(await before({ command, cwd })));
`;

const PY_DRIVER = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("guard", sys.argv[1])
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)
hooks = {}
class Ctx:
    def register_hook(self, name, fn):
        hooks[name] = fn
guard.register(Ctx())
out = hooks["pre_tool_call"](tool_name="terminal", args={"command": sys.argv[2], "workdir": sys.argv[3]}, task_id="t")
print(json.dumps(out or {"action": "allow"}))
`;

function tsHost(name, rel, driver) {
  const file = copy(rel);
  return {
    name,
    judge: async (command, opts) => jsonVerdict(await run(process.execPath, [driver, file, command, opts.cwd], '', opts)),
  };
}

function hosts() {
  const driver = path.join(tmp, 'ts-driver.cjs');
  fs.writeFileSync(driver, `(async () => {${TS_DRIVER}})().catch((e) => { console.error(e); process.exit(1); });`);
  const pyDriver = path.join(tmp, 'py-driver.py');
  fs.writeFileSync(pyDriver, PY_DRIVER);
  const toolInput = (command, cwd) => ({ tool_name: 'terminal', tool_input: { command }, cwd });
  const python = copy('scripts/hooks/hermes/plugin/guard-git-plugin.py');
  const core = 'skills/guard-git/scripts/block-dangerous-git.sh';
  return [
    ...['codex', 'codebuddy', 'qwen', 'trae'].map((h) =>
      shellHost(h, `scripts/hooks/${h}/pre-tool-git-guard.sh`, toolInput)),
    shellHost('windsurf', 'scripts/hooks/windsurf/pre-tool-git-guard.sh',
      (command, cwd) => ({ tool_info: { command_line: command, cwd } })),
    shellHost('hermes-shell', 'scripts/hooks/hermes/shell/block-dangerous-terminal.sh', toolInput),
    {
      name: 'hermes-plugin',
      judge: async (command, opts) => jsonVerdict(
        await run('python3', ['-I', pyDriver, python, command, opts.cwd], '', opts), 'action'),
    },
    tsHost('cline', 'scripts/hooks/cline/plugin/guard-git-plugin.ts', driver),
    tsHost('kilocode', 'scripts/hooks/kilocode/plugin/guard-git-plugin.ts', driver),
    shellHost('shared-core (claude)', core, toolInput, exitVerdict),
    shellHost('shared-core (gemini)', core, toolInput, (r) => jsonVerdict(r, 'decision', 'deny'),
      { GIT_GUARDRAILS_MODE: 'gemini' }),
  ];
}

function makeRepo(name, branch) {
  const repo = path.join(tmp, name);
  const git = (...args) => {
    const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  };
  spawnSync('git', ['init', '-q', '-b', 'main', repo]);
  git('-c', 'user.email=f@example.com', '-c', 'user.name=f', 'commit', '-q', '--allow-empty', '-m', 'init');
  if (branch !== 'main') git('checkout', '-q', '-b', branch);
  return repo;
}

async function pool(items, fn) {
  let next = 0;
  const worker = async () => { while (next < items.length) await fn(items[next++]); };
  await Promise.all(Array.from({ length: Math.max(2, os.cpus().length) }, worker));
}

/** A PATH with the tools the shell templates use, and no node. */
function pathWithoutNode() {
  const bin = path.join(tmp, 'no-node-bin');
  fs.mkdirSync(bin);
  for (const tool of ['bash', 'cat', 'dirname', 'git', 'jq', 'grep', 'sed', 'tr', 'python3', 'env']) {
    const found = spawnSync('bash', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).stdout.trim();
    if (found) fs.symlinkSync(found, path.join(bin, tool));
  }
  return bin;
}

async function main() {
  const failures = [];
  const repos = { main: makeRepo('on-main', 'main'), [FEATURE]: makeRepo('on-feature', FEATURE) };
  const env = { ...BASE_ENV, BIGPOWERS_HOME: ROOT };
  const list = hosts();
  const cases = loadYaml(FIXTURE).cases;

  const reference = [];
  for (const c of cases) {
    const cwd = repos[c.branch || FEATURE];
    const got = exitVerdict(await run('bash', [path.join(ROOT, 'hooks/pre-tool-use.sh')],
      JSON.stringify({ command: c.command, cwd }), { cwd, env: BASE_ENV }));
    if (got !== c.verdict) failures.push(`claude guard: want ${c.verdict}, got ${got} :: ${c.command}`);
    reference.push(got);
  }

  const rows = list.flatMap((host) => cases.map((c, i) => ({ host, c, want: reference[i] })));
  await pool(rows, async ({ host, c, want }) => {
    const got = await host.judge(c.command, { cwd: repos[c.branch || FEATURE], env });
    if (got !== want) failures.push(`${host.name}: want ${want}, got ${got} :: ${c.command}`);
  });

  // A guard that cannot judge blocks: node missing, or the package nowhere to be found.
  const noNode = { ...env, PATH: pathWithoutNode() };
  const noPackage = { ...BASE_ENV, HOME: tmp, PATH: `${path.join(tmp, 'no-node-bin')}` };
  fs.symlinkSync(process.execPath, path.join(tmp, 'lone-node'));
  const loneBin = path.join(tmp, 'lone-bin');
  fs.mkdirSync(loneBin);
  fs.symlinkSync(path.join(tmp, 'lone-node'), path.join(loneBin, 'node'));
  noPackage.PATH = `${loneBin}:${noPackage.PATH}`;
  for (const host of list) {
    const cwd = repos[FEATURE];
    // The TypeScript plugins run inside node; their "node missing" is a PATH without it.
    const without = await host.judge('git status', { cwd, env: noNode });
    if (without !== 'block') failures.push(`${host.name}: without node want block, got ${without}`);
    // Skipped when a bigpowers package sits next to the real node binary: the guard rightly finds it.
    if (!fs.existsSync(path.join(path.dirname(process.execPath), '../lib/node_modules/bigpowers'))) {
      const lost = await host.judge('git status', { cwd, env: noPackage });
      if (lost !== 'block') failures.push(`${host.name}: without the package want block, got ${lost}`);
    }
  }

  // With no BIGPOWERS_HOME, a copy finds the package in the project's node_modules.
  const project = makeRepo('project', FEATURE);
  fs.mkdirSync(path.join(project, 'node_modules'));
  fs.symlinkSync(ROOT, path.join(project, 'node_modules/bigpowers'));
  for (const host of list) {
    const got = await host.judge('git status', { cwd: project, env: BASE_ENV });
    if (got !== 'allow') failures.push(`${host.name}: node_modules discovery want allow, got ${got}`);
  }

  console.log('=== test-host-guard-parity ===');
  for (const host of list) {
    const mine = failures.filter((f) => f.startsWith(`${host.name}:`)).length;
    console.log(`  ${mine ? 'FAIL' : 'PASS'}: ${host.name}${mine ? ` (${mine} disagreements)` : ''}`);
  }
  for (const failure of failures) console.log(`    ${failure}`);
  console.log(`${list.length} guards, ${cases.length} commands, ${failures.length} disagreements`);
  return failures.length === 0 ? 0 : 1;
}

main()
  .then((code) => { fs.rmSync(tmp, { recursive: true, force: true }); process.exit(code); })
  .catch((error) => { console.error(error); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(1); });
