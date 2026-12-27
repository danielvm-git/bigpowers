// FORK-014: audit-ui access and content checks, run inside the page, plus the
// protected inventory and the house-style sample. Rule IDs and thresholds come from
// references/RULES-UNIVERSAL.md (CLR, CTL, TXT, VIS, FOC groups); the WCAG numbers
// are the criteria modern-web-guidance cites (see references/SOURCES.md).
(() => {
  const A = globalThis.__auditUi;
  const FIELD = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="submit"]):not([type="button"]):not([type="image"]), select, textarea';

  const isLarge = (cs) => parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.66 && Number(cs.fontWeight) >= 700);

  // WCAG 1.4.3: 4.5:1, or 3:1 for large text. Disabled controls are exempt.
  A.checkTextContrast = (f) => {
    let unknown = 0;
    for (const el of A.textHosts()) {
      if (el.closest(':disabled, [aria-disabled="true"]')) continue;
      const bg = A.backgroundOf(el);
      if (!bg) { unknown += 1; continue; }
      const cs = getComputedStyle(el);
      const fg = A.blend(A.rgba(cs.color), bg);
      const ratio = A.contrast(fg, bg);
      const need = isLarge(cs) ? 3 : 4.5;
      if (ratio < need) f.add('U-CLR-1', 'P0', el, `${ratio.toFixed(2)}:1 (needs ${need}:1), ${cs.color} on rgb(${bg.slice(0, 3).join(', ')})`);
    }
    return unknown;
  };

  // How far one box's boundary (bottom border or own fill) stands out from what is behind it.
  const boundaryContrast = (box) => {
    const page = A.backgroundOf(box.parentElement);
    if (!page) return null;
    const cs = getComputedStyle(box);
    const fill = A.blend(A.rgba(cs.backgroundColor), page);
    const edge = parseFloat(cs.borderBottomWidth) > 0 ? A.blend(A.rgba(cs.borderBottomColor), page) : fill;
    return Math.max(A.contrast(edge, page), A.contrast(fill, page));
  };

  // A borderless input often sits in a wrapper that draws the field; a wrapper
  // that hugs the input (within 48px wider) counts as its boundary.
  const fieldBoxes = (el) => {
    const w = el.getBoundingClientRect().width;
    return [el, el.parentElement, el.parentElement?.parentElement].filter((b) => b && b !== document.body && b.getBoundingClientRect().width <= w + 48);
  };

  // WCAG 1.4.11: a field's boundary needs 3:1 against the page.
  A.checkFieldEdges = (f) => {
    for (const el of document.querySelectorAll(FIELD)) {
      if (!A.isShown(el) || el.disabled || el.closest('[aria-hidden="true"]')) continue;
      const ratios = fieldBoxes(el).map(boundaryContrast).filter((r) => r !== null);
      const best = ratios.length ? Math.max(...ratios) : null;
      if (best !== null && best < 3) f.add('U-CLR-2', 'P0', el, `field boundary ${best.toFixed(2)}:1 against the page (needs 3:1)`);
    }
  };

  // Names a picture inside the control gives it: img alt, an aria-label on an svg or
  // role=img, an svg <title> (a sponsor logo link is named by its svg's aria-label).
  const pictureNames = (el) => [...el.querySelectorAll('img[alt], svg[aria-label], [role="img"][aria-label], svg title')]
    .map((p) => p.getAttribute('alt') || p.getAttribute('aria-label') || p.textContent || '').join(' ');

  const labelText = (el) => {
    const by = (el.getAttribute('aria-labelledby') || '').split(/\s+/).map((id) => document.getElementById(id)?.innerText || '').join(' ');
    const labels = el.labels ? [...el.labels].map((l) => l.innerText).join(' ') : '';
    return [by, el.getAttribute('aria-label'), labels, el.getAttribute('title'), pictureNames(el)].join(' ').trim();
  };

  // WCAG 4.1.2 / 3.3.2: every control has a name; a placeholder is not a label.
  A.checkNames = (f) => {
    for (const el of A.interactive()) {
      const isField = el.matches(FIELD);
      const name = labelText(el) || (isField ? '' : (el.innerText || el.value || '').trim());
      if (name) continue;
      if (isField && el.getAttribute('placeholder')) f.add('U-CTL-6', 'P1', el, `placeholder "${el.getAttribute('placeholder')}" is the only label`);
      else f.add('U-CTL-9', 'P0', el, 'control has no accessible name');
    }
  };

  const centre = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  const distanceToRect = (p, r) => Math.hypot(Math.max(r.left - p.x, 0, p.x - r.right), Math.max(r.top - p.y, 0, p.y - r.bottom));
  // WCAG 2.5.8 exempts links inside a sentence.
  const isInlineLink = (el) => el.tagName === 'A' && getComputedStyle(el).display === 'inline' && (el.parentElement?.innerText || '').trim().length > (el.innerText || '').trim().length + 1;

  // WCAG 2.5.8: 24x24, or a 24px circle around the centre that touches no other target.
  A.checkTargets = (f) => {
    const targets = A.interactive().filter((el) => !isInlineLink(el));
    const rects = targets.map((el) => el.getBoundingClientRect());
    let small44 = 0;
    targets.forEach((el, i) => {
      const r = rects[i];
      // The 44px touch note counts controls only; text links in a list are fine at 24px.
      if ((r.width < 44 || r.height < 44) && el.tagName !== 'A') small44 += 1;
      if (r.width >= 24 && r.height >= 24) return;
      const c = centre(r);
      const near = rects.some((o, j) => j !== i && distanceToRect(c, o) < 12);
      if (near) f.add('U-CTL-7', 'P0', el, `${Math.round(r.width)}x${Math.round(r.height)}px target with a neighbour inside the 24px circle`);
    });
    if (innerWidth <= 768 && small44 > 0) f.add('U-CTL-8', 'P2', document.body, `${small44} tap target(s) under 44px at ${innerWidth}px`);
  };

  A.checkHeadings = (f) => {
    const hs = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter((h) => A.isShown(h));
    const ones = hs.filter((h) => h.tagName === 'H1').length;
    if (ones !== 1) f.add('U-TXT-3', 'P2', document.body, `${ones} h1 elements (expected 1)`);
    hs.forEach((h, i) => {
      const jump = i > 0 ? Number(h.tagName[1]) - Number(hs[i - 1].tagName[1]) : 0;
      if (jump > 1) f.add('U-TXT-3', 'P2', h, `heading level skips from ${hs[i - 1].tagName} to ${h.tagName}`);
    });
  };

  // Hallmark gate 75: running text under 12px, any functional text under 11px.
  A.checkTextSize = (f) => {
    for (const el of A.textHosts()) {
      const size = parseFloat(getComputedStyle(el).fontSize);
      const words = el.innerText.trim().split(/\s+/).length;
      if (size < 11 || (size < 12 && words >= 4)) f.add('U-TXT-1', 'P1', el, `${size}px text`);
    }
  };

  A.checkImages = (f) => {
    for (const img of document.querySelectorAll('img')) {
      if (!A.isShown(img) && img.complete && img.naturalWidth) continue;
      if (!img.getAttribute('src') || (img.complete && img.naturalWidth === 0)) f.add('U-VIS-4', 'P0', img, `image did not load: ${img.getAttribute('src') || '(no src)'}`);
    }
  };

  A.checkHiddenFocusable = (f) => {
    const sel = '[aria-hidden="true"] :is(a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]))';
    for (const el of document.querySelectorAll(sel)) {
      if (el.tabIndex >= 0 && !el.disabled && !el.closest('[inert]') && A.isShown(el)) f.add('U-FOC-7', 'P0', el, 'focusable inside aria-hidden: keyboard reaches what a screen reader cannot');
    }
  };

  const textOf = (el) => (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 80);

  // What a fix must not drop silently: the anti-slop-redesign protected list and the
  // Hallmark redesign record (links, forms, fields, test hooks, headings, labels).
  A.inventory = () => ({
    title: document.title,
    links: [...document.querySelectorAll('a[href]')].map((a) => `${a.getAttribute('href')} ${textOf(a)}`.trim()),
    forms: [...document.querySelectorAll('form')].map((fm) => fm.getAttribute('action') || '(no action)'),
    fields: [...document.querySelectorAll('input, select, textarea')].map((el) => `${el.tagName.toLowerCase()}[name=${el.name || ''}][type=${el.type || ''}]`),
    testids: [...document.querySelectorAll('[data-testid]')].map((el) => el.getAttribute('data-testid')),
    headings: [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((h) => `${h.tagName} ${textOf(h)}`),
    buttons: [...document.querySelectorAll('button, [role="button"], input[type="submit"]')].map(textOf),
  });

  const SAMPLE_PROPS = ['fontFamily', 'fontSize', 'fontWeight', 'borderRadius', 'height', 'paddingLeft', 'borderTopWidth'];
  const kindKey = (el) => {
    const filled = A.rgba(getComputedStyle(el).backgroundColor)[3] > 0;
    const base = el.matches(FIELD) ? 'field' : el.matches('button, [role="button"], input[type="submit"]') ? 'button' : el.tagName.toLowerCase();
    return base === 'button' ? `button/${filled ? 'filled' : 'plain'}` : base;
  };

  // Computed styles per component kind, for the house-style comparison (U-CON-1).
  // Plain links are left out: their size follows the sentence they sit in.
  A.styleSample = () => [...document.querySelectorAll(`button, [role="button"], input[type="submit"], ${FIELD}, h1, h2, h3`)]
    .filter((el) => A.isShown(el) && !A.isVisuallyHidden(el))
    .slice(0, 400)
    .map((el) => {
      const cs = getComputedStyle(el);
      const props = Object.fromEntries(SAMPLE_PROPS.map((p) => [p, p === 'height' ? `${Math.round(el.getBoundingClientRect().height)}px` : cs[p]]));
      return { kind: kindKey(el), element: A.describe(el), props };
    });
})();
