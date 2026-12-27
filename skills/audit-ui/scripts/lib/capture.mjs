// FORK-014: page preparation and capture for probe-ui.mjs.
// Settle before measuring: fonts loaded, lazy images forced in, the page scrolled
// through once and two frames painted (Hallmark's capture discipline; SOURCES.md).
import { join } from 'node:path';
import { inPageSource } from './browser.mjs';

const FONT_WAIT_MS = 3000;
const IMAGE_WAIT_MS = 10000;
// WCAG 1.4.12 text spacing: content must survive these values without loss.
const TEXT_SPACING_CSS = '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }';

export async function settlePage(page, extraWaitMs) {
  await page.evaluate(async ({ fontWait, imageWait }) => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (document.fonts) await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, fontWait))]);
    for (const img of document.querySelectorAll('img[loading="lazy"]')) img.loading = 'eager';
    for (let y = 0; y < document.documentElement.scrollHeight; y += 700) { scrollTo(0, y); await frame(); }
    scrollTo(0, 0);
    const waiting = [...document.images].filter((i) => !i.complete);
    const loaded = waiting.map((i) => new Promise((r) => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); }));
    await Promise.race([Promise.all(loaded), new Promise((r) => setTimeout(r, imageWait))]);
    await frame();
  }, { fontWait: FONT_WAIT_MS, imageWait: IMAGE_WAIT_MS });
  if (extraWaitMs > 0) await page.waitForTimeout(extraWaitMs);
}

// "class" toggles the dark class (Tailwind); any other name is set to the theme value.
export async function applyTheme(page, themeAttr, theme) {
  if (!themeAttr) return;
  await page.evaluate(({ attr, value }) => {
    const root = document.documentElement;
    if (attr === 'class') root.classList.toggle('dark', value === 'dark');
    else root.setAttribute(attr, value);
  }, { attr: themeAttr, value: theme });
}

export async function injectChecks(page) {
  await page.evaluate(inPageSource());
}

export const runPageChecks = (page) => page.evaluate(async () => {
  const A = globalThis.__auditUi;
  const f = A.finder();
  await A.checkCoveredText(f);
  A.checkCoveredControls(f);
  for (const check of ['checkOverflowX', 'checkHiddenAtRest', 'checkTruncation', 'checkLabelWrap', 'checkSliver', 'checkCrowdedHeads', 'checkCrampedBoxes', 'checkRhythm', 'checkStickyStack', 'checkFieldEdges', 'checkNames', 'checkTargets', 'checkHeadings', 'checkTextSize', 'checkImages', 'checkHiddenFocusable']) A[check](f);
  const unknownBackgrounds = A.checkTextContrast(f);
  return { findings: f.out, counts: f.counts, unknownBackgrounds };
});

// Re-measures fit and overflow under WCAG text spacing. Only what spacing newly
// breaks is U-FIT-5; a hit the base pass already holds stays under its own rule.
export async function textSpacingPass(page, baseFindings) {
  const known = new Set(baseFindings.map((b) => `${b.rule}|${b.element}`));
  await page.addStyleTag({ content: TEXT_SPACING_CSS });
  const hits = await page.evaluate(async () => {
    const A = globalThis.__auditUi;
    const f = A.finder();
    A.checkTruncation(f);
    A.checkOverflowX(f);
    await A.checkCoveredText(f);
    return f.out;
  });
  return hits
    .filter((h) => !known.has(`${h.rule}|${h.element}`))
    .map((h) => ({ ...h, rule: 'U-FIT-5', priority: 'P0', evidence: `under WCAG 1.4.12 text spacing: ${h.evidence}` }));
}

export async function forcedColoursShot(page, file) {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.screenshot({ path: file, fullPage: true });
  await page.emulateMedia({ forcedColors: 'none' });
}

// Uncaught exceptions are P0 (the page is broken); console errors are P1 leads.
export function watchErrors(page) {
  const bucket = { pageErrors: [], consoleErrors: [] };
  page.on('pageerror', (e) => bucket.pageErrors.push(String(e.message).split('\n')[0]));
  page.on('console', (m) => { if (m.type() === 'error') bucket.consoleErrors.push(m.text().slice(0, 160)); });
  return {
    reset: () => { bucket.pageErrors.length = 0; bucket.consoleErrors.length = 0; },
    findings: () => [
      ...bucket.pageErrors.slice(0, 5).map((e) => ({ rule: 'U-HON-4', priority: 'P0', element: 'page', evidence: `uncaught error: ${e}` })),
      ...bucket.consoleErrors.slice(0, 5).map((e) => ({ rule: 'U-HON-4', priority: 'P1', element: 'console', evidence: `console error: ${e}` })),
    ],
  };
}

export const slugOf = (route) => route.replace(/^https?:\/\/[^/]+/, '').replace(/[?#].*$/, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'root';

export const shotPath = (outDir, route, width, theme, suffix = '') => join(outDir, `${slugOf(route)}__${width}__${theme}${suffix}.png`);
