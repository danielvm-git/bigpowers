// FORK-015: effort pass. Counts what each recorded path costs the user: actions,
// fields, keystrokes and page loads. Evidence for proposals (UX-PATTERNS.md); no anomalies.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cover } from '../engine.mjs';
import { fieldsOf, mutationIndex } from '../recording.mjs';

function countPath(steps, api) {
  const fields = fieldsOf(steps);
  let loads = 0;
  steps.forEach((s, i) => { if (s.op === 'goto' || (i > 0 && s.at && s.at !== steps[i - 1].at)) loads += 1; });
  return {
    actions: steps.length, clicks: steps.filter((s) => s.op === 'click').length, fields: fields.length,
    keystrokes: fields.reduce((n, f) => n + String(f.value ?? '').length, 0), pageLoads: loads,
    requests: steps.reduce((n, s) => n + (s.requests?.length ?? 0), 0), submitsAt: mutationIndex(steps, api),
  };
}

export async function run(r) {
  const effort = {};
  for (const [label, steps] of r.paths) effort[label] = countPath(steps, r.plan.api);
  writeFileSync(join(r.out, 'effort.json'), `${JSON.stringify(effort, null, 1)}\n`);
  cover(r, 'effort', 'ran', { paths: Object.keys(effort).length, effort });
}
