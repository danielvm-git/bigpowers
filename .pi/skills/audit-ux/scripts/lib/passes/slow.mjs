// FORK-015: slow-device pass. Replays each happy path with the CPU four times slower
// and a slow network, and reports main-content paint and interaction delays
// (X-SPEED-1 2.5 s, X-SPEED-2 200 and 500 ms). Chromium only: it uses CDP throttling.
import { perform, withOverrides } from '../actions.mjs';
import { anomaly, caseOverrides, cover, happyPaths, outOfTime, runCase } from '../engine.mjs';
import { settle } from '../oracles.mjs';

const PASS = 'slow';
const LCP_LIMIT = 2500;
const INP_GOOD = 200;
const INP_POOR = 500;
const DEFAULTS = { cpu: 4, latency_ms: 150, down_kbps: 1600, up_kbps: 750 };

// The observers report through a binding, so entries survive the page navigating away.
const OBSERVE = () => {
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__auxReport?.({ kind: 'lcp', ms: e.startTime, url: location.pathname }); }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__auxReport?.({ kind: 'event', ms: e.duration, name: e.name, url: location.pathname }); }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
};

async function throttle(h, s) {
  const cdp = await h.context.newCDPSession(h.page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: s.cpu });
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: s.latency_ms, downloadThroughput: (s.down_kbps * 1024) / 8, uploadThroughput: (s.up_kbps * 1024) / 8 });
}

function judge(r, label, entries) {
  const lcp = new Map();
  for (const e of entries.filter((x) => x.kind === 'lcp')) lcp.set(e.url, Math.max(lcp.get(e.url) ?? 0, e.ms));
  for (const [url, ms] of lcp) if (ms > LCP_LIMIT) anomaly(r, PASS, 'X-SPEED-1', { path: label, url, evidence: `main content painted after ${Math.round(ms)} ms on the slow profile` });
  const worst = entries.filter((x) => x.kind === 'event').sort((a, b) => b.ms - a.ms)[0];
  if (worst && worst.ms > INP_GOOD) anomaly(r, PASS, 'X-SPEED-2', { path: label, url: worst.url, evidence: `a ${worst.name} took ${Math.round(worst.ms)} ms to paint on the slow profile${worst.ms > INP_POOR ? ' (over 500 ms: P1)' : ''}` });
  return { lcp: Object.fromEntries(lcp), worstEventMs: Math.round(worst?.ms ?? 0) };
}

async function slowPath(r, label, steps, s) {
  return runCase(r, PASS, label, {}, async (h) => {
    const entries = [];
    await h.context.exposeBinding('__auxReport', (src, e) => { entries.push(e); });
    await h.context.addInitScript(OBSERVE);
    await throttle(h, s);
    const ov = caseOverrides(r, steps);
    for (const step of steps) {
      await perform(h.page, withOverrides(step, ov), r.plan.base);
      await settle(h.page, h.ev, { min: 300, quiet: 400, max: 15000 });
    }
    await h.page.waitForTimeout(500);
    return judge(r, label, entries);
  });
}

export async function run(r) {
  const s = { ...DEFAULTS, ...(r.plan.slow ?? {}) };
  for (const [label, steps] of happyPaths(r)) {
    if (outOfTime(r)) { cover(r, PASS, 'cut', { path: label }); return; }
    cover(r, PASS, 'ran', { path: label, profile: s, metrics: await slowPath(r, label, steps, s) });
  }
}
