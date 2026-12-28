// FORK-015: helpers shared by the machine passes.
import { fieldsOf, mutationIndex, mutationOf } from '../recording.mjs';
import { locate } from '../actions.mjs';

export const LOCALE_TAGS = { hu: 'hu-HU', en: 'en-GB', de: 'de-DE' };
export const localeTag = (l) => LOCALE_TAGS[l] ?? l;
export const short = (v, n = 60) => JSON.stringify(String(v).length > n ? `${String(v).slice(0, n)}…` : String(v));

// What a path submits: the submit step, the fields typed before it, and where success leads.
export function submitContext(run, steps) {
  const m = mutationIndex(steps, run.plan.api);
  if (m < 0) return null;
  return { m, submit: steps[m].target ?? null, fields: fieldsOf(steps).filter((f) => f.step < m), successUrl: steps[m].at ?? null, call: mutationOf(steps[m], run.plan.api) };
}

export const isMutation = (run) => (r) => !['GET', 'HEAD', 'OPTIONS'].includes(r.method) && r.path.startsWith(run.plan.api);

export const normalise = (s) => String(s ?? '').normalize('NFC').replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();

function numberForms(value, locale) {
  const raw = String(value).trim();
  const local = Number(raw.replace(/[\s  ]/g, '').replace(',', '.'));
  const plain = Number(raw);
  const forms = new Set();
  for (const n of [local, plain]) {
    if (!Number.isFinite(n)) continue;
    forms.add(String(n));
    forms.add(normalise(new Intl.NumberFormat(localeTag(locale)).format(n)));
  }
  return [...forms];
}

// A saved value "shows" when the page text holds it verbatim, or, for numbers, in any
// format the locale writes it. Comparison ignores whitespace runs and NBSP.
export function shownIn(text, value, cls, locale) {
  const page = normalise(text);
  const v = normalise(value);
  if (!v) return true;
  if (page.includes(v)) return true;
  if (['number', 'money'].includes(cls)) return numberForms(value, locale).some((f) => page.includes(f));
  return false;
}

export const enabled = (page, target) => (target ? locate(page, target).isEnabled({ timeout: 500 }).catch(() => true) : Promise.resolve(true));

export async function firstColumn(page) {
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll('table tbody tr')];
    const cells = rows.length ? rows.map((r) => r.cells[0]) : [...document.querySelectorAll('[role="row"]')].map((r) => r.querySelector('[role="cell"], [role="gridcell"]'));
    return cells.filter(Boolean).map((c) => c.innerText.trim());
  }).catch(() => []);
}

export const sortedBy = (list, locale) => [...list].sort(new Intl.Collator(localeTag(locale)).compare);
export const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
