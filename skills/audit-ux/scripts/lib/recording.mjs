// FORK-015: the recording is the contract between the agent's walk and the
// machine passes. walk.mjs appends one JSON line per step; replay.mjs groups the
// lines by path label (H1, U1, S1...) and replays them.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { checkStep, targetKey } from './actions.mjs';

const BOOKKEEPING = ['mark', 'shot', 'snapshot'];
const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];

export class RecordingError extends Error {
  constructor(problem, remediation) {
    super(`${problem}\n  remediation: ${remediation}`);
    this.name = 'RecordingError';
  }
}

export const appendStep = (file, entry) => appendFileSync(file, `${JSON.stringify(entry)}\n`);

function parseLine(line, i, file) {
  try {
    const step = JSON.parse(line);
    checkStep(step, `${file}:${i + 1}`);
    return step;
  } catch (err) {
    throw new RecordingError(`${file}:${i + 1} is not a recording step (${String(err.message).split('\n')[0]})`,
      'keep only lines that walk.mjs wrote; re-record the path with walk.mjs when in doubt');
  }
}

export function readRecording(file) {
  if (!existsSync(file)) throw new RecordingError(`no recording at ${file}`, 'walk the happy path with walk.mjs first; it writes recording.jsonl');
  const lines = readFileSync(file, 'utf8').split('\n').filter((l) => l.trim());
  return lines.map((l, i) => parseLine(l, i, file));
}

// Path label -> the steps that act on the page, in order.
export function pathsOf(steps) {
  const paths = new Map();
  for (const step of steps) {
    if (BOOKKEEPING.includes(step.op)) continue;
    const label = step.path ?? 'H1';
    if (!paths.has(label)) paths.set(label, []);
    paths.get(label).push(step);
  }
  return paths;
}

const mutating = (req, api) => !SAFE_METHODS.includes(req.method) && (!api || req.path.startsWith(api));

// The submit step: the first step that sent a state-changing request to the app's API.
export function mutationIndex(pathSteps, api) {
  return pathSteps.findIndex((s) => (s.requests ?? []).some((r) => mutating(r, api)));
}

export const mutationOf = (step, api) => (step?.requests ?? []).find((r) => mutating(r, api)) ?? null;

// Every field the path fills, with the facts the walk recorded about it.
export function fieldsOf(pathSteps) {
  const fields = [];
  pathSteps.forEach((step, i) => {
    if (step.op === 'fill') fields.push({ key: targetKey(step.target), target: step.target, value: step.value, meta: step.meta ?? null, step: i });
    if (step.op === 'fillForm') step.fields.forEach((f) => fields.push({ key: targetKey(f.target), target: f.target, value: f.value, meta: f.meta ?? null, step: i }));
  });
  return fields;
}

// The API calls a path makes, deduplicated by method and path pattern (numeric ids collapsed).
export function apiCallsOf(pathSteps, api) {
  const seen = new Map();
  pathSteps.forEach((step, i) => {
    for (const r of step.requests ?? []) {
      if (api && !r.path.startsWith(api)) continue;
      const pattern = r.path.replace(/\/\d+(?=\/|$)/g, '/*').replace(/[?#].*$/, '');
      const key = `${r.method} ${pattern}`;
      if (!seen.has(key)) seen.set(key, { method: r.method, pattern, step: i });
    }
  });
  return [...seen.values()];
}
