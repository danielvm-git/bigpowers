// FORK-014: audit-ui layout checks, run inside the page. Rule IDs and priorities
// come from references/RULES-UNIVERSAL.md (VIS, FIT, SPC, STR groups).
// The covered-text method (elementFromPoint at the centre of each text run, pinned
// chrome excused) follows Hallmark gate 73; see references/SOURCES.md.
(() => {
  const A = globalThis.__auditUi;
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const isDataText = (s) => /\d/.test(s);

  const isClearPseudo = (el, which) => {
    const ps = getComputedStyle(el, which);
    return /^(none|normal)$/.test(ps.content) || (A.rgba(ps.backgroundColor)[3] === 0 && ps.backgroundImage === 'none');
  };

  // A hit outside the top element's own box came from its pseudo-element: the
  // stretched-link overlay (a transparent ::after over a whole card) covers nothing.
  const hitClearPseudo = (top, x, y) => {
    const r = top.getBoundingClientRect();
    const inside = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    return !inside && isClearPseudo(top, '::before') && isClearPseudo(top, '::after');
  };

  // The element on top at (x, y) belongs to `el` when it is el, inside it, or holds it.
  const ownsPoint = (el, x, y) => {
    const ghost = getComputedStyle(el).pointerEvents === 'none';
    if (ghost) el.style.setProperty('pointer-events', 'auto', 'important');
    const top = document.elementFromPoint(x, y);
    if (ghost) el.style.removeProperty('pointer-events');
    if (!top || top === el || el.contains(top) || top.contains(el) || hitClearPseudo(top, x, y)) return true;
    const cs = getComputedStyle(top);
    const clear = A.rgba(cs.backgroundColor)[3] === 0 && cs.backgroundImage === 'none' && !(top.innerText || '').trim();
    return A.isPinned(top) || clear || Number(cs.opacity) < 0.05;
  };

  const firstTextRect = (host) => {
    const range = document.createRange();
    range.selectNodeContents(host);
    return [...range.getClientRects()].find((r) => r.width >= 6 && r.height >= 6) || null;
  };

  // Text inside a control is U-VIS-2's: one covered button is one finding, not two.
  A.checkCoveredText = async (f) => {
    const hosts = A.textHosts().filter((h) => !A.isPinned(h) && !h.closest(A.INTERACTIVE)).slice(0, 1500);
    const flagged = new Set();
    const step = Math.max(200, innerHeight - 100);
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      scrollTo(0, y);
      await frame();
      for (const host of hosts) {
        const r = flagged.has(host) ? null : firstTextRect(host);
        if (!r || r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) continue;
        if (ownsPoint(host, r.left + r.width / 2, r.top + r.height / 2)) continue;
        flagged.add(host);
        f.add('U-VIS-1', 'P0', host, `text painted under ${A.describe(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))}`);
      }
    }
    scrollTo(0, 0);
  };

  A.checkCoveredControls = (f) => {
    for (const el of A.interactive().slice(0, 200)) {
      if (A.isPinned(el)) continue;
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      if (!ownsPoint(el, r.left + r.width / 2, r.top + r.height / 2)) {
        f.add('U-VIS-2', 'P0', el, `control covered by ${A.describe(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))}`);
      }
    }
    scrollTo(0, 0);
  };

  // Measures elements, not the page scroll width: overflow-x: clip on html or body
  // hides the overflow without fixing it (modern-web-guidance form-factor-adaptation).
  A.checkOverflowX = (f) => {
    const edge = document.documentElement.clientWidth;
    const page = document.documentElement.scrollWidth - edge;
    if (page > 1) f.add('U-VIS-5', 'P0', document.documentElement, `page scrolls sideways by ${page}px at ${edge}px`);
    const clipped = [document.documentElement, document.body].some((n) => /hidden|clip/.test(getComputedStyle(n).overflowX));
    const reported = [];
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.right <= edge + 1 && r.left >= -1) continue;
      if (reported.some((p) => p.contains(el)) || !A.isShown(el) || A.isVisuallyHidden(el) || A.containedSideways(el)) continue;
      reported.push(el);
      const past = Math.round(Math.max(r.right - edge, -r.left));
      f.add('U-VIS-5', 'P0', el, `${past}px past the ${edge}px viewport edge${clipped ? ' (html/body clip hides it)' : ''}`);
    }
  };

  // Hallmark gate 62: text that waits for a script to become visible ships blank.
  A.checkHiddenAtRest = (f) => {
    let total = 0;
    let hidden = 0;
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      const host = t.parentElement;
      const len = t.textContent.trim().length;
      if (!len || !host || host.closest('script, style, noscript, template, dialog, [popover], [role="menu"], details:not([open]), [hidden], [aria-hidden="true"]')) continue;
      if (getComputedStyle(host).display === 'none') continue;
      total += len;
      if (!(host.checkVisibility ? host.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true)) hidden += len;
    }
    if (total > 500 && hidden > 150 && hidden / total > 0.3) {
      f.add('U-VIS-3', 'P0', document.body, `${Math.round((100 * hidden) / total)}% of the text is still hidden after load`);
    }
  };

  const hasReveal = (el) => Boolean(el.closest('[title]') || el.getAttribute('aria-label') || el.getAttribute('aria-describedby'));

  A.checkTruncation = (f) => {
    for (const el of A.textHosts()) {
      const cs = getComputedStyle(el);
      const wide = el.scrollWidth > el.clientWidth + 1 && /hidden|clip/.test(cs.overflowX);
      const tall = el.scrollHeight > el.clientHeight + 1 && /hidden|clip/.test(cs.overflowY);
      if (!wide && !tall) continue;
      const text = el.innerText.trim();
      if (/^H[1-6]$/.test(el.tagName)) f.add('U-FIT-2', 'P1', el, 'heading truncated');
      else if (!hasReveal(el)) f.add('U-FIT-1', isDataText(text) ? 'P0' : 'P1', el, `text cut off with no way to read it: "${text.slice(0, 40)}"`);
    }
  };

  A.checkLabelWrap = (f) => {
    const primary = 'button, [role="button"], input[type="submit"], input[type="button"], nav a, header a';
    for (const el of document.querySelectorAll(`${primary}, footer a, [role="tab"], nav[aria-label*="readcrumb" i] a`)) {
      if (!A.isShown(el) || A.isVisuallyHidden(el) || A.lineCount(el) < 2) continue;
      const crumb = el.closest('footer, nav[aria-label*="readcrumb" i]') || el.getAttribute('role') === 'tab';
      if (crumb) f.add('U-FIT-4', 'P2', el, 'link label wraps');
      else if (el.matches(primary)) f.add('U-FIT-3', 'P1', el, `control label wraps onto ${A.lineCount(el)} lines`);
    }
  };

  // A wrapping control label is U-FIT-3's, so controls are left out here.
  A.checkSliver = (f) => {
    for (const el of A.textHosts().filter((h) => !h.closest(A.INTERACTIVE))) {
      const size = parseFloat(getComputedStyle(el).fontSize);
      const r = el.getBoundingClientRect();
      if (A.lineCount(el) >= 4 && r.width < 8 * size) f.add('U-FIT-6', 'P2', el, `${Math.round(r.width)}px wide over ${A.lineCount(el)} lines`);
    }
  };

  const shownSiblings = (el) => [...el.parentElement.children].filter((c) => A.isShown(c));

  // Hallmark gate 71: a heading belongs to what it heads, so it sits closer to it.
  A.checkCrowdedHeads = (f) => {
    for (const h of document.querySelectorAll('h2, h3, h4')) {
      if (!A.isShown(h) || h.parentElement.getBoundingClientRect().height < 200) continue;
      const sibs = shownSiblings(h);
      const i = sibs.indexOf(h);
      if (i < 1 || i > sibs.length - 2) continue;
      const above = h.getBoundingClientRect().top - sibs[i - 1].getBoundingClientRect().bottom;
      const below = sibs[i + 1].getBoundingClientRect().top - h.getBoundingClientRect().bottom;
      if (above < 0.75 * below && below - above >= 12) f.add('U-SPC-4', 'P2', h, `${Math.round(above)}px above, ${Math.round(below)}px below`);
    }
  };

  const isBoxed = (el, cs) => {
    const own = A.rgba(cs.backgroundColor);
    const allSides = ['Top', 'Right', 'Bottom', 'Left'].every((s) => parseFloat(cs[`border${s}Width`]) > 0);
    return (own[3] > 0 && el.parentElement && A.contrast(own, A.backgroundOf(el.parentElement) || own) > 1.05) || allSides;
  };

  // Hallmark gate 72: text pressed against the inside edge of a filled or framed box.
  A.checkCrampedBoxes = (f) => {
    for (const el of A.textHosts()) {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (r.width < 100 || r.height < 30 || el.matches('td, th, input, select, textarea') || !isBoxed(el, cs)) continue;
      const lines = A.visibleTextRects(el);
      if (!lines.length) continue;
      const t = { left: Math.min(...lines.map((q) => q.left)), right: Math.max(...lines.map((q) => q.right)), top: Math.min(...lines.map((q) => q.top)), bottom: Math.max(...lines.map((q) => q.bottom)) };
      const em = parseFloat(cs.fontSize);
      const side = Math.min(t.left - r.left, r.right - t.right);
      const end = Math.min(t.top - r.top, r.bottom - t.bottom);
      if (side < Math.max(8, Math.min(0.5 * em, 24)) || end < Math.max(4, Math.min(0.3 * em, 12))) {
        f.add('U-SPC-5', 'P1', el, `text ${Math.round(side)}px from the side, ${Math.round(end)}px from top or bottom`);
      }
    }
  };

  const gapsOf = (rects, axis) => rects.slice(1).map((r, i) => (axis === 'row' ? r.left - rects[i].right : r.top - rects[i].bottom));

  // Siblings of one kind (same tag, same first class: list rows, cards, fields)
  // share one gap; mixed content (a heading, then prose) is spaced unevenly on purpose.
  const kindOf = (el) => `${el.tagName}.${typeof el.className === 'string' ? el.className.trim().split(/\s+/)[0] : ''}`;

  // One gap per group; 1 to 3px edge misses read as mistakes, wider ones as intent.
  A.checkRhythm = (f) => {
    for (const box of document.querySelectorAll('body *')) {
      if (box.closest('svg')) continue;
      const kids = [...box.children].filter((c) => A.isShown(c) && !A.isPinned(c));
      if (kids.length < 3 || new Set(kids.map(kindOf)).size > 1) continue;
      const rects = kids.map((c) => c.getBoundingClientRect());
      const row = rects.every((r) => Math.abs(r.top - rects[0].top) < 1);
      const col = rects.every((r) => Math.abs(r.left - rects[0].left) < 4);
      if (!row && !col) continue;
      const gaps = gapsOf(rects, row ? 'row' : 'col').map(Math.round);
      if (gaps.every((g) => g >= 0) && Math.max(...gaps) - Math.min(...gaps) > 2) f.add('U-SPC-2', 'P2', box, `uneven gaps ${gaps.join('/')}px`);
      const lefts = rects.map((r) => Math.round(r.left));
      const miss = Math.max(...lefts) - Math.min(...lefts);
      if (col && miss >= 1 && miss <= 3) f.add('U-SPC-3', 'P2', box, `left edges differ by ${miss}px`);
    }
  };

  // Hallmark gate 56: two top: 0 stickies in ONE scroll container slide under each
  // other; stickies in separate scrollers never meet.
  A.checkStickyStack = (f) => {
    const groups = new Map();
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      if (cs.position !== 'sticky' || cs.top !== '0px' || !A.isShown(el)) continue;
      const scroller = A.scrollParent(el);
      groups.set(scroller, [...(groups.get(scroller) || []), el]);
    }
    for (const stuck of groups.values()) {
      if (stuck.length > 1) f.add('U-STR-4', 'P1', stuck[1], `${stuck.length} sticky elements share top: 0 in one scroll container`);
    }
  };
})();
