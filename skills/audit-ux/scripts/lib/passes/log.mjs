// FORK-015: log pass. Reads the server log around the whole run and reports errors
// the screen never showed (X-SPEED-3). start() takes a baseline before the first
// pass; run() reads what the other passes caused.
import { anomaly, cover } from '../engine.mjs';
import { runCommand } from '../plan.mjs';

const PASS = 'log';
const PATTERN = /\b(error|exception|fatal|unhandled|traceback|panic)\b/i;
const MAX_REPORTED = 20;

const read = (r) => runCommand(r.plan.log, { since: new Date(r.started).toISOString() }).split('\n');

export function start(r) {
  if (!r.plan.log) return;
  try { r.logBaseline = read(r).length; } catch (err) { r.logError = String(err.message).split('\n')[0]; }
}

// Same message with different numbers or times counts once.
const shape = (line) => line.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z?/g, '<time>').replace(/\d+/g, '#');

export async function run(r) {
  if (!r.plan.log) { cover(r, PASS, 'skipped', { reason: 'the plan names no log command' }); return; }
  if (r.logError) { cover(r, PASS, 'error', { reason: r.logError }); return; }
  const fresh = read(r).slice(r.logBaseline ?? 0);
  const pattern = r.plan.log_pattern ? new RegExp(r.plan.log_pattern, 'i') : PATTERN;
  const seen = new Map();
  for (const line of fresh.filter((l) => pattern.test(l))) {
    const key = shape(line);
    seen.set(key, { line: line.slice(0, 300), count: (seen.get(key)?.count ?? 0) + 1 });
  }
  [...seen.values()].slice(0, MAX_REPORTED).forEach((e) => anomaly(r, PASS, 'X-SPEED-3', { evidence: `server log (${e.count}x): ${e.line}` }));
  cover(r, PASS, 'ran', { newLines: fresh.length, errors: seen.size });
}
