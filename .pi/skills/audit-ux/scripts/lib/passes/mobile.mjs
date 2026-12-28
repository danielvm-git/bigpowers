// FORK-015: mobile pass. Replays each happy path at 375 px with touch: taps instead
// of clicks. A step that cannot finish fails X-KEY-2 (P0 when the persona is mobile).
import { locate, perform, withOverrides } from '../actions.mjs';
import { anomaly, caseOverrides, cover, happyPaths, outOfTime, runCase } from '../engine.mjs';
import { settle, since } from '../oracles.mjs';
import { isMutation, submitContext } from './common.mjs';

const PASS = 'mobile';

async function touchPath(r, label, steps) {
  const ctx = submitContext(r, steps);
  return runCase(r, PASS, label, { mobile: true }, async (h) => {
    const ov = caseOverrides(r, steps);
    const t0 = Date.now();
    for (let i = 0; i < steps.length; i += 1) {
      const step = withOverrides(steps[i], ov);
      try {
        if (step.op === 'click') await locate(h.page, step.target).tap({ timeout: 5000 });
        else await perform(h.page, step, r.plan.base);
      } catch (err) {
        anomaly(r, PASS, 'X-KEY-2', { path: label, step: i, evidence: `at 375 px with touch, step ${i} fails: ${String(err.message).split('\n').find((l) => /intercepts|outside|not visible|timeout/i.test(l)) ?? String(err.message).split('\n')[0]}` });
        return false;
      }
      await settle(h.page, h.ev, { min: 50, quiet: 150 });
    }
    const done = !ctx || since(h.ev.responses, t0).filter(isMutation(r)).some((m) => m.status < 300);
    if (!done) anomaly(r, PASS, 'X-KEY-2', { path: label, evidence: 'every step ran at 375 px, yet the task did not finish' });
    return done;
  });
}

export async function run(r) {
  for (const [label, steps] of happyPaths(r)) {
    if (outOfTime(r)) { cover(r, PASS, 'cut', { path: label }); return; }
    cover(r, PASS, 'ran', { path: label, completed: await touchPath(r, label, steps) });
  }
}
