// FORK-015: sibling pass. Runs the same flow and fault cases on a new path and on a
// sibling path of the same kind (an existing create form), then compares outcomes.
// A difference is X-WORD-2: the same action behaves differently on two screens.
import { anomaly, cover, outOfTime } from '../engine.mjs';
import { submitContext } from './common.mjs';
import { faultCase } from './fault.mjs';
import { flowCase } from './flow.mjs';

const PASS = 'sibling';
const FLOW = ['double', 'leaveLink', 'leaveReload', 'session'];
const FAULTS = ['500', 'timeout', '422'];

async function outcomes(r, label, steps) {
  const ctx = submitContext(r, steps);
  if (!ctx) return null;
  const out = {};
  for (const name of FLOW) out[`flow ${name}`] = await flowCase(r, label, steps, ctx, name);
  for (const fault of FAULTS) out[`fault ${fault}`] = await faultCase(r, label, steps, { ...ctx.call, pattern: ctx.call.path.replace(/\/\d+(?=\/|$)/g, '/*').replace(/[?#].*$/, ''), step: ctx.m }, fault);
  return out;
}

const rulesOf = (list) => (list ?? []).filter((f) => f.rule !== 'NOTE').map((f) => f.rule).sort().join(',') || 'pass';

export async function run(r) {
  const pairs = Object.entries(r.plan.siblings).filter(([a, b]) => r.paths.has(a) && r.paths.has(b));
  if (!pairs.length) { cover(r, PASS, 'skipped', { reason: 'the plan maps no recorded path to a recorded sibling path' }); return; }
  for (const [mine, theirs] of pairs) {
    if (outOfTime(r)) { cover(r, PASS, 'cut', { path: mine }); return; }
    const a = await outcomes(r, mine, r.paths.get(mine));
    const b = await outcomes(r, theirs, r.paths.get(theirs));
    if (!a || !b) { cover(r, PASS, 'skipped', { path: mine, reason: 'one of the two paths sends no state-changing request' }); continue; }
    const diffs = Object.keys(a).filter((k) => rulesOf(a[k]) !== rulesOf(b[k])).map((k) => `${k}: ${mine} ${rulesOf(a[k])} / ${theirs} ${rulesOf(b[k])}`);
    for (const d of diffs) anomaly(r, PASS, 'X-WORD-2', { path: mine, sibling: theirs, evidence: d });
    cover(r, PASS, 'ran', { path: mine, sibling: theirs, compared: Object.keys(a).length, differences: diffs.length });
  }
}
