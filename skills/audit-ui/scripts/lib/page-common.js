// FORK-014: audit-ui in-page helpers, shared by page-layout.js and page-a11y.js.
// probe-ui.mjs injects these files with page.evaluate (CDP Runtime.evaluate), which a
// strict Content-Security-Policy cannot block, unlike an injected <script> tag.
(() => {
  const A = (globalThis.__auditUi = globalThis.__auditUi || {});
  // Per rule and page: enough rows to locate a pattern without flooding the report.
  const CAP_PER_RULE = 12;
  const SKIP_TEXT = 'script, style, noscript, template, svg, [aria-hidden="true"], [hidden]';
  const swatch = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const colourCache = new Map();

  A.describe = (el) => {
    if (!el || !el.tagName) return '?';
    const tag = el.tagName.toLowerCase();
    const testid = el.getAttribute('data-testid');
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    const key = el.id ? `#${el.id}` : testid ? `[data-testid="${testid}"]` : cls ? `.${cls}` : '';
    const text = (el.getAttribute('aria-label') || el.innerText || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 32);
    return `${tag}${key}${text ? ` "${text}"` : ''}`;
  };

  A.isShown = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    if (el.checkVisibility) return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const cs = getComputedStyle(el);
    return cs.visibility === 'visible' && Number(cs.opacity) > 0;
  };

  // A visually-hidden utility (sr-only) is meant to be invisible: never a finding.
  A.isVisuallyHidden = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return (r.width <= 1 && r.height <= 1) || cs.clip === 'rect(0px, 0px, 0px, 0px)' || cs.clipPath === 'inset(50%)';
  };

  A.isPinned = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (/fixed|sticky/.test(getComputedStyle(n).position)) return true;
    }
    return false;
  };

  // An ancestor below body that scrolls or clips sideways contains the overflow:
  // a scroller is meant to run past the edge, a clipping box is a designed bleed.
  // Only html/body clipping hides content without containing it (U-VIS-5).
  A.containedSideways = (el) => {
    for (let n = el.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      if (getComputedStyle(n).overflowX !== 'visible') return true;
    }
    return false;
  };

  A.scrollParent = (el) => {
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(n).overflowY)) return n;
    }
    return document.documentElement;
  };

  // Any CSS colour syntax (rgb, oklch, color()) through the canvas, so the
  // contrast maths never sees a format it cannot parse.
  A.rgba = (css) => {
    if (colourCache.has(css)) return colourCache.get(css);
    swatch.clearRect(0, 0, 1, 1);
    swatch.fillStyle = '#000';
    swatch.fillStyle = css;
    swatch.fillRect(0, 0, 1, 1);
    const d = swatch.getImageData(0, 0, 1, 1).data;
    const out = [d[0], d[1], d[2], d[3] / 255];
    colourCache.set(css, out);
    return out;
  };

  A.blend = (top, bottom) => {
    const a = top[3];
    return [0, 1, 2].map((i) => Math.round(top[i] * a + bottom[i] * (1 - a))).concat(1);
  };

  A.contrast = (c1, c2) => {
    const lin = (v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    const [hi, lo] = [lum(c1), lum(c2)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  const canvasColour = () => {
    const dark = /dark/.test(getComputedStyle(document.documentElement).colorScheme) && matchMedia('(prefers-color-scheme: dark)').matches;
    return dark ? [18, 18, 18, 1] : [255, 255, 255, 1];
  };

  // The colour painted behind an element, or null when an image or gradient is
  // in the stack: those cases go to the screenshot review instead of a guess.
  A.backgroundOf = (el) => {
    const layers = [];
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return null;
      const c = A.rgba(cs.backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 1) break;
    }
    return layers.reverse().reduce((under, layer) => A.blend(layer, under), canvasColour());
  };

  A.textHosts = () => {
    const hosts = new Set();
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      const host = t.parentElement;
      if (!t.textContent.trim() || !host || hosts.has(host) || host.closest(SKIP_TEXT)) continue;
      if (A.isShown(host) && !A.isVisuallyHidden(host)) hosts.add(host);
    }
    return [...hosts];
  };

  A.INTERACTIVE = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [tabindex]:not([tabindex="-1"])';

  // Controls under aria-hidden are U-FOC-7's alone; names and targets do not apply there.
  A.interactive = () => [...document.querySelectorAll(A.INTERACTIVE)].filter((el) => !el.closest('[aria-hidden="true"]')).filter((el) => A.isShown(el) && !A.isVisuallyHidden(el) && !el.closest('[inert]'));

  const hiddenWithin = (node, root) => {
    for (let n = node; n && n !== root.parentElement; n = n.parentElement) if (A.isVisuallyHidden(n)) return true;
    return false;
  };

  // The text a sighted user sees. Screen-reader-only text sits at its own clipped
  // position and would read as an extra line or a stray edge (found on GOV.UK toggles).
  A.visibleTextRects = (el) => {
    const rects = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      const host = t.parentElement;
      if (!t.textContent.trim() || !host || host.closest(SKIP_TEXT) || !A.isShown(host) || hiddenWithin(host, el)) continue;
      const range = document.createRange();
      range.selectNodeContents(t);
      rects.push(...[...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1));
    }
    return rects;
  };

  // Rects that overlap vertically share a line, so a mixed-size label is one line.
  A.lineCount = (el) => {
    let lines = 0;
    let bottom = -Infinity;
    for (const r of A.visibleTextRects(el).sort((a, b) => a.top - b.top)) {
      if (r.top >= bottom - 1) lines += 1;
      bottom = r.top >= bottom - 1 ? r.bottom : Math.max(bottom, r.bottom);
    }
    return lines;
  };

  // What focus can change besides the outline, read focused and again blurred.
  A.focusStyle = (el) => {
    const cs = getComputedStyle(el);
    return { bg: cs.backgroundColor, shadow: cs.boxShadow, color: cs.color };
  };

  A.finder = () => {
    const out = [];
    const counts = {};
    const add = (rule, priority, el, evidence) => {
      counts[rule] = (counts[rule] || 0) + 1;
      if (counts[rule] <= CAP_PER_RULE) out.push({ rule, priority, element: A.describe(el), evidence });
    };
    return { add, out, counts };
  };
})();
