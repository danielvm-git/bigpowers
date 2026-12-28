// FORK-015: test values for the fuzz and odd passes (fixtures/test-values.json).
// A field's class comes from the plan first (the agent knows a tax number when it
// sees one), then from the field's own markup.
import { readFileSync } from 'node:fs';

export const EXPECTS = ['accept', 'reject', 'either'];
const DEFAULT_LIMIT = 12;

export class ValuesError extends Error {
  constructor(problem, remediation) {
    super(`${problem}\n  remediation: ${remediation}`);
    this.name = 'ValuesError';
  }
}

export function loadValues(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new ValuesError(`cannot read test values ${file} (${String(err.message).split('\n')[0]})`, 'pass --values <skill-dir>/fixtures/test-values.json');
  }
}

// Generator entries keep the JSON readable: 5001 characters stay one line.
export function expand(entry) {
  if (Object.hasOwn(entry, 'v')) return entry.v;
  if (entry.gen === 'repeat') return `${entry.prefix ?? ''}${String(entry.char).repeat(entry.n)}${entry.suffix ?? ''}`;
  throw new ValuesError(`value entry ${JSON.stringify(entry).slice(0, 80)} has neither v nor a known gen`, 'use {"v": "..."} or {"gen": "repeat", "char": "a", "n": 256}');
}

export function inferClass(meta) {
  if (!meta) return 'text';
  if (meta.tag === 'textarea') return 'free_text';
  if (['email', 'tel', 'number', 'date', 'search'].includes(meta.type)) return { tel: 'phone' }[meta.type] ?? meta.type;
  if (['numeric', 'decimal'].includes(meta.inputmode)) return 'number';
  return 'text';
}

export const classFor = (field, plan) => plan.fields?.[field.key]?.class ?? inferClass(field.meta);

// Locale entries first (they test the formats users type), then the generic class.
export function entriesFor(data, cls, locale) {
  const local = data.locales?.[locale]?.[cls];
  const generic = data.classes?.[cls] ?? data.domain?.[cls];
  const all = [...(Array.isArray(local) ? local : []), ...(Array.isArray(generic) ? generic : [])];
  const seen = new Set();
  return all.filter((e) => { const v = expand(e); if (seen.has(v)) return false; seen.add(v); return true; });
}

export function casesFor(data, field, plan) {
  const cls = classFor(field, plan);
  const limit = plan.fields?.[field.key]?.limit ?? plan.values_per_field ?? DEFAULT_LIMIT;
  const overrides = plan.fields?.[field.key]?.expect ?? {};
  return entriesFor(data, cls, plan.locale).slice(0, limit).map((e) => {
    const value = expand(e);
    return { value, expect: overrides[value] ?? e.expect, why: e.why, rule: e.rule ?? null, cls };
  });
}

// Unique fields (a tax number, an e-mail) need a new valid value per case, or the
// second case meets a "duplicate" error that has nothing to do with the test.
const W = [9, 7, 3, 1, 9, 7, 3];
const FRESH = {
  hu_tax: () => {
    const base = Array.from({ length: 7 }, () => Math.floor(Math.random() * 10)).join('');
    const sum = W.reduce((a, w, i) => a + Number(base[i]) * w, 0);
    return `${base}${(10 - (sum % 10)) % 10}-${1 + Math.floor(Math.random() * 5)}-42`;
  },
  email: (recorded, n) => `case-${n}-${Math.random().toString(36).slice(2, 7)}@example.test`,
  suffix: (recorded, n) => `${recorded} ${n}`,
};
export const FRESH_KINDS = Object.keys(FRESH);

export function freshValue(kind, recorded, n) {
  const make = FRESH[kind];
  if (!make) throw new ValuesError(`fresh kind '${kind}' is unknown`, `use one of ${FRESH_KINDS.join(', ')}`);
  return make(recorded, n);
}

export function checkValues(data) {
  const problems = [];
  const visit = (where, list) => list.forEach((e, i) => {
    try { expand(e); } catch (err) { problems.push(`${where}[${i}]: ${err.message.split('\n')[0]}`); }
    if (!EXPECTS.includes(e.expect)) problems.push(`${where}[${i}]: expect '${e.expect}' is not one of ${EXPECTS.join(', ')}`);
    if (!e.why) problems.push(`${where}[${i}]: missing why`);
  });
  for (const [k, list] of Object.entries(data.classes ?? {})) visit(`classes.${k}`, list);
  for (const [loc, groups] of Object.entries(data.locales ?? {})) {
    for (const [k, list] of Object.entries(groups)) if (Array.isArray(list)) visit(`locales.${loc}.${k}`, list);
  }
  for (const [k, list] of Object.entries(data.domain ?? {})) visit(`domain.${k}`, list);
  return problems;
}
