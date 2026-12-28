import { BookingError } from './errors.js';

const DAY = 86_400_000;
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const bad = () => { throw new BookingError('invalid_rule'); };

function check(rule, start) {
  const { freq, interval = 1, count, until, byDay, byMonthDay } = rule;
  if (!['daily', 'weekly', 'monthly'].includes(freq)) bad();
  if (!Number.isInteger(interval) || interval < 1) bad();
  if ((count === undefined) === (until === undefined)) bad();
  if (count !== undefined && !(Number.isInteger(count) && count >= 1 && count <= 500)) bad();
  if (until !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(until)) bad();
  const first = Date.parse(`${start.slice(0, 10)}T00:00:00Z`);
  const weekday = DAYS[new Date(first).getUTCDay()];
  if (byDay !== undefined && (freq !== 'weekly' || !byDay.every((d) => DAYS.includes(d))
    || !byDay.includes(weekday))) bad();
  if (byMonthDay !== undefined) {
    const day = new Date(first).getUTCDate();
    const isLast = new Date(first + DAY).getUTCDate() === 1;
    if (freq !== 'monthly' || (byMonthDay === -1 ? !isLast : byMonthDay !== day)) bad();
  }
  return { first, weekday, interval };
}

function* candidates(rule, { first, weekday, interval }) {
  if (rule.freq === 'daily') for (let t = first; ; t += interval * DAY) yield t;
  if (rule.freq === 'weekly') {
    const byDay = rule.byDay ?? [weekday];
    const monday = first - ((new Date(first).getUTCDay() + 6) % 7) * DAY;
    for (let week = monday; ; week += interval * 7 * DAY) {
      for (let i = 0; i < 7; i += 1) {
        const t = week + i * DAY;
        if (t >= first && byDay.includes(DAYS[new Date(t).getUTCDay()])) yield t;
      }
    }
  }
  const f = new Date(first);
  const wanted = rule.byMonthDay ?? f.getUTCDate();
  for (let m = f.getUTCMonth(); ; m += interval) {
    const length = new Date(Date.UTC(f.getUTCFullYear(), m + 1, 0)).getUTCDate();
    const day = wanted === -1 ? length : wanted;
    yield day <= length ? Date.UTC(f.getUTCFullYear(), m, day) : null;
  }
}

/** Original wall-clock starts of a series. */
export function expand(rule, start) {
  const context = check(rule, start);
  const out = [];
  const limit = rule.until === undefined ? Infinity : Date.parse(`${rule.until}T00:00:00Z`);
  let steps = 0;
  for (const t of candidates(rule, context)) {
    steps += 1;
    if (steps > 100_000) break;
    if (t === null) continue;
    if (t > limit || out.length === (rule.count ?? 500)) break;
    out.push(`${isoDay(t)}${start.slice(10)}`);
  }
  return out;
}
