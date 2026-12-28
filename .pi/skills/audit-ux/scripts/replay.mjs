#!/usr/bin/env node
// FORK-015: audit-ux machine passes. Replays the agent's recording under the
// approved machine plan and writes anomalies.json, coverage.json and effort.json.
// It reports anomalies; the agent triages each one into a finding or a non-issue.
// Machine plan, passes and output shapes: ../REFERENCE.md § Machine plan, § Passes.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadPlaywright, launchBrowser, SetupError } from './lib/browser.mjs';
import { createRun, cover, outOfTime, writeResults } from './lib/engine.mjs';
import { loadPlan, PASSES, PlanError } from './lib/plan.mjs';
import { readRecording, RecordingError } from './lib/recording.mjs';
import { loadValues, ValuesError } from './lib/values.mjs';
import * as log from './lib/passes/log.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_VALUES = join(HERE, '..', 'fixtures', 'test-values.json');
const USAGE = `usage: replay.mjs --recording <recording.jsonl> --plan <machine-plan.json> --out <dir> [--values <test-values.json>] [--passes a,b] [--no-traces]
       replay.mjs --self-test [--quick]`;

class ArgError extends Error {}

function readArgs(argv) {
  const o = { traces: true };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i].replace(/^--/, '');
    if (key === 'no-traces') { o.traces = false; continue; }
    if (['self-test', 'quick'].includes(key)) { o[key] = true; continue; }
    if (!['recording', 'plan', 'out', 'values', 'passes'].includes(key)) throw new ArgError(`unknown argument '${argv[i]}'`);
    const v = argv[(i += 1)];
    if (v === undefined || v.startsWith('--')) throw new ArgError(`--${key} needs a value`);
    o[key] = v;
  }
  if (!o['self-test'] && (!o.recording || !o.plan || !o.out)) throw new ArgError('--recording, --plan and --out are required');
  return o;
}

const loadPass = (name) => import(pathToFileURL(join(HERE, 'lib', 'passes', `${name}.mjs`)).href);

// log brackets the run: its baseline before the first pass, its read after the last.
export async function runReplay({ recording, plan, out, values, passes, traces = true, pw }) {
  const p = typeof plan === 'string' ? loadPlan(plan) : plan;
  const chosen = (passes ?? p.passes).filter((n) => PASSES.includes(n));
  const playwright = pw ?? (await loadPlaywright());
  const browser = await launchBrowser(playwright);
  const run = createRun({ pw: playwright, browser, plan: p, steps: readRecording(recording), values: loadValues(values ?? DEFAULT_VALUES), out: resolve(out), traces });
  try {
    if (chosen.includes('log')) log.start(run);
    for (const name of chosen.filter((n) => n !== 'log')) {
      if (outOfTime(run)) { cover(run, name, 'cut', { reason: 'machine budget reached before this pass' }); continue; }
      const t0 = Date.now();
      try { await (await loadPass(name)).run(run); } catch (err) { cover(run, name, 'error', { reason: String(err.message).split('\n')[0] }); }
      cover(run, name, 'time', { seconds: Math.round((Date.now() - t0) / 1000) });
    }
    if (chosen.includes('log')) await log.run(run);
  } finally {
    await browser.close().catch(() => {});
  }
  return { run, summary: writeResults(run) };
}

async function main() {
  const o = readArgs(process.argv.slice(2));
  if (o['self-test']) {
    const { runSelfTest } = await import('./lib/self-test.mjs');
    process.exitCode = (await runSelfTest({ quick: Boolean(o.quick) })) ? 0 : 1;
    return;
  }
  const { summary } = await runReplay({ ...o, passes: o.passes ? o.passes.split(',') : undefined });
  process.stdout.write(`${JSON.stringify(summary, null, 1)}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    const known = [ArgError, SetupError, PlanError, RecordingError, ValuesError].some((E) => err instanceof E);
    process.stderr.write(`replay: ${known ? err.message : err.stack}${err instanceof ArgError ? `\n${USAGE}` : ''}\n`);
    process.exit(err instanceof ArgError ? 64 : 2);
  });
}
