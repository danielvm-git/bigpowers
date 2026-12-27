// FORK-014: keyboard focus walk for probe-ui.mjs (U-FOC-1, U-FOC-2).
// A focus indicator is judged by its pixels: each stop is captured focused and
// blurred, and identical captures mean the keyboard user sees nothing (WCAG 2.4.7).
// The outline's contrast decides only when the outline is the sole change: a
// transparent outline beside a fill change is the forced-colours pattern GOV.UK uses.
const MAX_STOPS = 40;
const PAD = 6;

const stopInfo = (page) => page.evaluate(() => {
  const A = globalThis.__auditUi;
  const el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) return null;
  globalThis.__auditUiFocus = el;
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const outline = cs.outlineStyle === 'none' ? [0, 0, 0, 0] : A.rgba(cs.outlineColor);
  const visibleRing = parseFloat(cs.outlineWidth) > 0 && outline[3] > 0;
  const behind = A.backgroundOf(el.parentElement) || [255, 255, 255, 1];
  return {
    element: A.describe(el), rect: { x: r.left, y: r.top, width: r.width, height: r.height },
    ratio: visibleRing ? A.contrast(A.blend(outline, behind), behind) : null,
    noOutline: cs.outlineStyle === 'none', focused: A.focusStyle(el),
  };
});

const clipFor = (rect, viewport) => {
  const x = Math.max(0, rect.x - PAD);
  const y = Math.max(0, rect.y - PAD);
  const width = Math.min(viewport.width - x, rect.width + 2 * PAD);
  const height = Math.min(viewport.height - y, rect.height + 2 * PAD);
  return width >= 2 && height >= 2 ? { x, y, width, height } : null;
};

const captureBlurred = async (page, clip) => {
  const focused = await page.screenshot({ clip });
  const blurredStyle = await page.evaluate(() => {
    globalThis.__auditUiFocus.blur();
    return globalThis.__auditUi.focusStyle(globalThis.__auditUiFocus);
  });
  const blurred = await page.screenshot({ clip });
  await page.evaluate(() => globalThis.__auditUiFocus.focus());
  return { invisible: focused.equals(blurred), blurredStyle };
};

const judgeStop = (info, { invisible, blurredStyle }) => {
  const at = { element: info.element };
  const fillOrShadowChanged = ['bg', 'shadow', 'color'].some((k) => info.focused[k] !== blurredStyle[k]);
  if (invisible) return { ...at, rule: 'U-FOC-1', priority: 'P0', evidence: 'no visible change on keyboard focus' };
  if (info.ratio !== null && info.ratio < 3 && !fillOrShadowChanged) return { ...at, rule: 'U-FOC-1', priority: 'P0', evidence: `focus ring ${info.ratio.toFixed(2)}:1 against its background (needs 3:1)` };
  if (info.noOutline && info.focused.shadow !== blurredStyle.shadow) return { ...at, rule: 'U-FOC-2', priority: 'P1', evidence: 'focus drawn with box-shadow and no outline: forced-colours mode removes it' };
  return null;
};

export async function walkFocus(page) {
  const findings = [];
  const seen = new Set();
  const viewport = page.viewportSize();
  await page.evaluate(() => { document.activeElement?.blur?.(); scrollTo(0, 0); });
  for (let i = 0; i < MAX_STOPS; i += 1) {
    await page.keyboard.press('Tab');
    const info = await stopInfo(page);
    const key = info && info.element + JSON.stringify(info.rect);
    if (!info || seen.has(key)) break;
    seen.add(key);
    const clip = clipFor(info.rect, viewport);
    const finding = clip ? judgeStop(info, await captureBlurred(page, clip)) : null;
    if (finding) findings.push(finding);
  }
  return { stops: seen.size, findings };
}
