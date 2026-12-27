// FORK-014: comparisons for probe-ui.mjs.
// compareInventory: what a fix round removed from a page (U-KEEP-1 wiring, U-KEEP-2 words).
// compareStyles: how a changed page's components differ from its sibling pages (U-CON-1).
const WIRING = ['links', 'forms', 'fields', 'testids'];
const WORDS = ['headings', 'buttons'];
// A value is the house style once a clear majority of a kind shares it.
const MODE_SHARE = 0.7;
const MIN_SAMPLES = 4;

const missing = (before = [], after = []) => {
  const left = [...after];
  return before.filter((item) => {
    const i = left.indexOf(item);
    if (i === -1) return true;
    left.splice(i, 1);
    return false;
  });
};

const keepFindings = (route, kinds, rule, priority, before, after) => kinds.flatMap((kind) =>
  missing(before[kind], after[kind]).map((item) => ({
    route, rule, priority, element: `${kind}: ${item}`, evidence: `present before the fix round, gone after`,
  })));

export function compareInventory(before, after) {
  return Object.keys(before).flatMap((route) => {
    const now = after[route];
    if (!now) return [{ route, rule: 'U-KEEP-1', priority: 'P0', element: route, evidence: 'route not probed after the fix round' }];
    return [
      ...keepFindings(route, WIRING, 'U-KEEP-1', 'P0', before[route], now),
      ...keepFindings(route, WORDS, 'U-KEEP-2', 'P1', before[route], now),
    ];
  });
}

const tally = (samples) => {
  const byKind = {};
  for (const s of samples) {
    for (const [prop, value] of Object.entries(s.props)) {
      const key = `${s.kind}|${prop}`;
      byKind[key] = byKind[key] || {};
      byKind[key][value] = (byKind[key][value] || 0) + 1;
    }
  }
  return byKind;
};

const houseValue = (counts) => {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const [value, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return total >= MIN_SAMPLES && n / total >= MODE_SHARE ? { value, n, total } : null;
};

// An element that also renders on the sibling pages is shared chrome (the header
// logo, the footer): the same component everywhere, so never a deviation.
export function compareStyles(siblingSamples, pageSamples, route) {
  const house = tally(siblingSamples);
  const shared = new Set(siblingSamples.map((s) => s.element));
  const findings = [];
  for (const s of pageSamples.filter((p) => !shared.has(p.element))) {
    for (const [prop, value] of Object.entries(s.props)) {
      const counts = house[`${s.kind}|${prop}`];
      const norm = counts ? houseValue(counts) : null;
      if (!norm || norm.value === value) continue;
      findings.push({
        route, rule: 'U-CON-1', priority: 'P1', element: s.element,
        evidence: `${s.kind} ${prop} ${value} here; ${norm.value} on ${norm.n} of ${norm.total} sibling-page ${s.kind} elements`,
      });
    }
  }
  return findings;
}
