// FORK-015: what a script can judge without taste. Each check maps to a rule in
// references/UX-RULES.md; the agent triages every anomaly before it becomes a finding.
import { locate, targetKey } from './actions.mjs';

const VISIBLE_CHANGE_MS = 1000;   // X-ERR-1, NNG-RT 1 s
const SPINNER_LIMIT_MS = 10000;   // X-ERR-2, NNG-RT 10 s
const POLL_MS = 100;
const BUSY = '[aria-busy="true"], [role="progressbar"], .spinner, .loading, [class*="spinner"]';
// X-ERR-5: text a user NEVER needs to read.
const RAW = [/\bundefined\b/, /\bNaN\b/, /\[object Object\]/, /Invalid Date/, /\bnull\b/, /Traceback \(most recent/, /\bat \S+ \(\S+:\d+:\d+\)/,
  /"(error|message|code|status)"\s*:/, /\b5\d\d (Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout)\b/, /\bstatus code \d{3}\b/i];

const TRACKED = ['document', 'fetch', 'xhr'];

export function watchPage(page) {
  const ev = { errors: [], console: [], responses: [], requests: [], dialogs: [], inflight: 0, lastNet: Date.now() };
  const done = (r) => { if (TRACKED.includes(r.resourceType())) { ev.inflight = Math.max(0, ev.inflight - 1); ev.lastNet = Date.now(); } };
  page.on('request', (r) => {
    if (!TRACKED.includes(r.resourceType())) return;
    ev.inflight += 1; ev.lastNet = Date.now();
    const u = new URL(r.url());
    ev.requests.push({ method: r.method(), path: u.pathname + u.search, at: Date.now() });
  });
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  page.on('pageerror', (e) => ev.errors.push(String(e.message).split('\n')[0]));
  page.on('console', (m) => { if (m.type() === 'error') ev.console.push(m.text().slice(0, 300)); });
  page.on('response', (r) => {
    const type = r.request().resourceType();
    if (!['document', 'fetch', 'xhr'].includes(type)) return;
    const u = new URL(r.url());
    ev.responses.push({ method: r.request().method(), path: u.pathname + u.search, status: r.status(), at: Date.now() });
  });
  page.on('dialog', (d) => { ev.dialogs.push({ type: d.type(), message: d.message().slice(0, 200) }); d.dismiss().catch(() => {}); });
  return ev;
}

// "networkidle" counts as reached before a click's fetch even starts. Instead: give
// the action a moment to start requests, then wait until none is in flight for a while.
export async function settle(page, ev, { min = 250, quiet = 300, max = 6000 } = {}) {
  const t0 = Date.now();
  await page.waitForTimeout(min);
  while (Date.now() - t0 < max) {
    if (ev.inflight === 0 && Date.now() - ev.lastNet >= quiet) break;
    await page.waitForTimeout(50);
  }
  await page.waitForLoadState('domcontentloaded').catch(() => {});
}

export const since = (list, t0) => list.filter((x) => (x.at ?? 0) >= t0);

export function rawTextHits(text, allow = []) {
  let clean = text;
  for (const a of allow) if (a) clean = clean.split(String(a)).join(' ');
  return RAW.filter((re) => re.test(clean)).map((re) => re.source);
}

export async function pageState(page, fields = []) {
  const values = {};
  for (const f of fields) values[f.key] = await locate(page, f.target).inputValue({ timeout: 500 }).catch(() => null);
  const dom = await page.evaluate(() => {
    const vis = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    const live = [...document.querySelectorAll('[role="alert"], [role="status"], [aria-live]:not([aria-live="off"])')]
      .filter(vis).map((el) => el.innerText.trim()).filter(Boolean);
    const invalid = [...document.querySelectorAll('[aria-invalid="true"]')].map((el) => el.getAttribute('name') || el.id || el.tagName);
    return { text: document.body ? document.body.innerText.slice(0, 20000) : '', live, invalid,
      focus: document.activeElement ? (document.activeElement.closest('[role="alert"]') ? 'alert' : document.activeElement.getAttribute('aria-invalid') === 'true' ? 'invalid' : document.activeElement.tagName) : '' };
  }).catch(() => ({ text: '', live: [], invalid: [], focus: '' }));
  return { url: page.url(), values, ...dom };
}

export const busyVisible = (page) => page.locator(BUSY).filter({ visible: true }).count().catch(() => 0);

async function waitForChange(page, before) {
  const end = Date.now() + VISIBLE_CHANGE_MS;
  while (Date.now() < end) {
    const s = await pageState(page);
    if (s.url !== before.url || s.text !== before.text || s.live.length > before.live.length) return true;
    await page.waitForTimeout(POLL_MS);
  }
  return false;
}

async function waitUntilIdle(page) {
  const end = Date.now() + SPINNER_LIMIT_MS;
  while (Date.now() < end) {
    if ((await busyVisible(page)) === 0) return true;
    await page.waitForTimeout(POLL_MS * 2);
  }
  return false;
}

// Two URLs name the same screen when only record ids differ (/clients/7, /clients/8).
export const sameRoute = (a, b) => {
  const norm = (u) => { try { return new URL(u).pathname.replace(/\/\d+(?=\/|$)/g, '/*'); } catch { return u; } };
  return Boolean(a && b) && norm(a) === norm(b);
};

const lostFields = (fields, now) => fields.filter((f) => now.values[f.key] !== null && String(now.values[f.key]) !== String(f.value)).map((f) => f.key);

// The seven error checks of WALK-METHOD.md, after one failure. Returns failing rules with evidence.
export async function errorChecks(page, { before, fields, submit, successUrl, allow }) {
  const out = [];
  if (!(await waitForChange(page, before))) out.push({ rule: 'X-ERR-1', evidence: 'no visible change within 1 s of the failure' });
  if (!(await waitUntilIdle(page))) out.push({ rule: 'X-ERR-2', evidence: 'a busy indicator still shows after 10 s' });
  const now = await pageState(page, fields);
  if (successUrl && sameRoute(now.url, successUrl) && !sameRoute(before.url, successUrl)) out.push({ rule: 'X-ERR-3', evidence: `moved to the success page ${now.url}` });
  const lost = lostFields(fields, now);
  if (lost.length) out.push({ rule: 'X-SAFE-1', evidence: `fields lost their values: ${lost.join(', ')}` });
  if (submit && !(await locate(page, submit).isEnabled({ timeout: 500 }).catch(() => true))) out.push({ rule: 'X-ERR-4', evidence: `submit control '${targetKey(submit)}' stays disabled` });
  const raw = rawTextHits(now.text, allow);
  if (raw.length) out.push({ rule: 'X-ERR-5', evidence: `raw text on screen: ${raw.join(' | ')}` });
  if (!now.live.length && !now.invalid.length) out.push({ rule: 'X-ERR-9', evidence: 'no alert, status or live region, and no aria-invalid field' });
  return { failures: out, state: now };
}
