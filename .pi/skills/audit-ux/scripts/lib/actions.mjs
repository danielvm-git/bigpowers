// FORK-015: one action executor for the agent's driver (walk.mjs) and for every
// machine pass (replay.mjs). Both MUST resolve targets the same way, or a replay
// would test a different control than the one the agent walked.
// Targets prefer accessible names: they survive markup changes better than CSS.

export class ActionError extends Error {
  constructor(problem, remediation) {
    super(`${problem}\n  remediation: ${remediation}`);
    this.name = 'ActionError';
  }
}

const OPS = ['goto', 'click', 'fill', 'fillForm', 'select', 'check', 'uncheck', 'press', 'back', 'reload', 'viewport', 'wait', 'mark', 'shot', 'snapshot'];
const TARGET_KEYS = ['role', 'label', 'text', 'testid', 'placeholder', 'css'];
const STEP_TIMEOUT_MS = 10000;

export const isOp = (op) => OPS.includes(op);

export function checkTarget(target, where) {
  if (!target || !TARGET_KEYS.some((k) => k in target)) {
    throw new ActionError(`${where}: target ${JSON.stringify(target)} names no control`,
      `use one of ${TARGET_KEYS.join(', ')}, e.g. {"role":"button","name":"Save"} or {"label":"Name"}`);
  }
}

// The key that identifies a field across the recording, the plan and the report.
export const targetKey = (t) => t?.label ?? t?.name ?? t?.placeholder ?? t?.testid ?? t?.text ?? t?.css ?? '';

export function locate(page, target) {
  checkTarget(target, 'locate');
  const exact = target.exact ?? false;
  if (target.role) return page.getByRole(target.role, target.name ? { name: target.name, exact } : {}).first();
  if (target.label) return page.getByLabel(target.label, { exact }).first();
  if (target.text) return page.getByText(target.text, { exact }).first();
  if (target.testid) return page.getByTestId(target.testid).first();
  if (target.placeholder) return page.getByPlaceholder(target.placeholder, { exact }).first();
  return page.locator(target.css).first();
}

// Field facts drive which test values a field gets (values.mjs).
export async function fieldMeta(locator) {
  return locator.evaluate((el) => ({
    tag: el.tagName.toLowerCase(), type: el.getAttribute('type') ?? '', inputmode: el.getAttribute('inputmode') ?? '',
    name: el.getAttribute('name') ?? '', required: el.required === true || el.getAttribute('aria-required') === 'true',
    maxlength: el.maxLength > 0 ? el.maxLength : null, autocomplete: el.getAttribute('autocomplete') ?? '',
  })).catch(() => null);
}

const absolute = (base, url) => (/^https?:/.test(url) ? url : new URL(url, base).href);

async function fillOne(page, target, value) {
  const loc = locate(page, target);
  await loc.fill(String(value), { timeout: STEP_TIMEOUT_MS });
}

const RUNNERS = {
  goto: (page, s, base) => page.goto(absolute(base, s.url), { waitUntil: 'domcontentloaded' }),
  click: (page, s) => locate(page, s.target).click({ timeout: STEP_TIMEOUT_MS }),
  fill: (page, s) => fillOne(page, s.target, s.value),
  fillForm: async (page, s) => { for (const f of s.fields) await fillOne(page, f.target, f.value); },
  select: (page, s) => locate(page, s.target).selectOption({ label: String(s.value) }, { timeout: STEP_TIMEOUT_MS })
    .catch(() => locate(page, s.target).selectOption(String(s.value), { timeout: STEP_TIMEOUT_MS })),
  check: (page, s) => locate(page, s.target).check({ timeout: STEP_TIMEOUT_MS }),
  uncheck: (page, s) => locate(page, s.target).uncheck({ timeout: STEP_TIMEOUT_MS }),
  press: (page, s) => (s.target ? locate(page, s.target).press(s.key) : page.keyboard.press(s.key)),
  back: (page) => page.goBack({ waitUntil: 'domcontentloaded' }),
  reload: (page) => page.reload({ waitUntil: 'domcontentloaded' }),
  viewport: (page, s) => page.setViewportSize({ width: s.width, height: s.height ?? 900 }),
  wait: (page, s) => page.waitForTimeout(Math.min(Number(s.ms) || 0, 30000)),
};

export function checkStep(step, where) {
  if (!step || !isOp(step.op)) throw new ActionError(`${where}: unknown op '${step?.op}'`, `use one of ${OPS.join(', ')}`);
  if (['click', 'fill', 'select', 'check', 'uncheck'].includes(step.op)) checkTarget(step.target, where);
  if (step.op === 'fillForm' && !Array.isArray(step.fields)) throw new ActionError(`${where}: fillForm needs fields[]`, 'pass [{"target":{...},"value":"..."}]');
  if (step.op === 'goto' && !step.url) throw new ActionError(`${where}: goto needs url`, 'pass a path such as "/clients/new"');
}

// Runs one step. mark, shot and snapshot are bookkeeping: the caller handles them.
export async function perform(page, step, base) {
  checkStep(step, 'perform');
  const run = RUNNERS[step.op];
  if (run) await run(page, step, base);
  await page.waitForLoadState('domcontentloaded').catch(() => {});
}

// The replay value of a fill: an override for this field key wins over the recording.
export const valueFor = (target, recorded, overrides) => {
  const key = targetKey(target);
  return overrides && Object.hasOwn(overrides, key) ? overrides[key] : recorded;
};

export function withOverrides(step, overrides) {
  if (!overrides) return step;
  if (step.op === 'fill') return { ...step, value: valueFor(step.target, step.value, overrides) };
  if (step.op === 'fillForm') return { ...step, fields: step.fields.map((f) => ({ ...f, value: valueFor(f.target, f.value, overrides) })) };
  return step;
}
