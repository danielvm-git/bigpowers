// FORK-015: keyboard pass. Replays each happy path with the keyboard alone: Tab to
// each control, type, Enter or Space. A control Tab never reaches fails X-KEY-1.
import { locate, perform, targetKey } from '../actions.mjs';
import { anomaly, caseOverrides, cover, happyPaths, outOfTime, runCase } from '../engine.mjs';
import { settle, since } from '../oracles.mjs';
import { isMutation, submitContext } from './common.mjs';

const PASS = 'kbd';
const MAX_TABS = 150;

async function tabTo(page, target) {
  const el = await locate(page, target).elementHandle({ timeout: 3000 }).catch(() => null);
  if (!el) return false;
  const focused = () => el.evaluate((n) => n === document.activeElement || n.contains(document.activeElement)).catch(() => false);
  for (let i = 0; i < MAX_TABS; i += 1) {
    if (await focused()) return true;
    await page.keyboard.press('Tab');
  }
  return focused();
}

async function typeInto(page, target, value) {
  if (!(await tabTo(page, target))) return false;
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(String(value));
  return true;
}

async function keyStep(r, h, step, ov) {
  if (step.op === 'fill') return typeInto(h.page, step.target, ov[targetKey(step.target)] ?? step.value);
  if (step.op === 'fillForm') {
    for (const f of step.fields) if (!(await typeInto(h.page, f.target, ov[targetKey(f.target)] ?? f.value))) return false;
    return true;
  }
  if (['click', 'check', 'uncheck', 'select'].includes(step.op)) {
    if (!(await tabTo(h.page, step.target))) return false;
    if (step.op === 'select') await locate(h.page, step.target).selectOption({ label: String(step.value) }).catch(() => {});
    else {
      const type = await locate(h.page, step.target).evaluate((n) => (n.getAttribute('type') ?? n.getAttribute('role') ?? '')).catch(() => '');
      await h.page.keyboard.press(['checkbox', 'radio', 'switch'].includes(type) ? ' ' : 'Enter');
    }
    return true;
  }
  await perform(h.page, step, r.plan.base);
  return true;
}

async function keyboardPath(r, label, steps) {
  const ctx = submitContext(r, steps);
  return runCase(r, PASS, label, {}, async (h) => {
    const ov = caseOverrides(r, steps);
    const t0 = Date.now();
    for (let i = 0; i < steps.length; i += 1) {
      if (!(await keyStep(r, h, steps[i], ov))) {
        anomaly(r, PASS, 'X-KEY-1', { path: label, step: i, evidence: `Tab never reaches the control for step ${i} (${JSON.stringify(steps[i].target ?? steps[i].fields?.map((f) => f.target))})` });
        return false;
      }
      await settle(h.page, h.ev, { min: 50, quiet: 150 });
    }
    const done = !ctx || since(h.ev.responses, t0).filter(isMutation(r)).some((m) => m.status < 300);
    if (!done) anomaly(r, PASS, 'X-KEY-1', { path: label, evidence: 'every control was reached, yet the task did not finish by keyboard' });
    return done;
  });
}

export async function run(r) {
  for (const [label, steps] of happyPaths(r)) {
    if (outOfTime(r)) { cover(r, PASS, 'cut', { path: label }); return; }
    cover(r, PASS, 'ran', { path: label, completed: await keyboardPath(r, label, steps) });
  }
}
