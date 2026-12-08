#!/usr/bin/env node
'use strict';
/*
 * grid-tokens.js — Müller-Brockmann editorial grid scaffold generator.
 *
 * Emits a self-contained CSS + JS scaffold for an editorial/magazine webpage
 * on a REAL, VISIBLE, VERIFIED modular grid:
 *
 *   • ONE source of truth: all grid params live in :root CSS variables.
 *   • The grid-toggle OVERLAY reads the SAME variables and lives in the SAME
 *     content box as the content, so its columns ARE the content columns
 *     (the fix for the "grid is slapped on top / misaligned" bug that happens
 *     when the overlay is a full-width sibling of a centered max-width container).
 *   • Subgrid "bands" so every element is placed by column LINE, not eyeballed.
 *   • Vertical rhythm locked to an 8px baseline (24px leading).
 *   • Runtime OPTICAL ALIGNMENT: display type is nudged so its INK (not its box)
 *     lands on the column line.
 *
 * No network, no credentials, no dependencies. Deterministic.
 *
 * Usage:
 *   node grid-tokens.js                      # print CSS + JS block
 *   node grid-tokens.js --scaffold           # print a full minimal HTML page
 *   node grid-tokens.js --cols 12 --baseline 8 --gutter 24 --margin 72 \
 *                       --maxw 1296 --accent "#e4002b"
 */

const USAGE = 'usage: grid-tokens.js [-h] [--cols COLS] [--baseline BASELINE] [--gutter GUTTER]\n' +
  '                      [--margin MARGIN] [--maxw MAXW] [--accent ACCENT] [--scaffold]';
const INT_OPTS = ['cols', 'baseline', 'gutter', 'margin', 'maxw'];

function css(c) {
  const lh = c.baseline * 3; // leading = 3 baselines
  return `:root{
  --cols:${c.cols};
  --bl:${c.baseline}px;            /* baseline unit */
  --lh:${lh}px;                    /* leading = 3 x baseline */
  --gutter:${c.gutter}px;
  --margin:${c.margin}px;
  --pad:${c.baseline * 12}px;        /* spread top/bottom pad (x baseline) */
  --maxw:${c.maxw}px;

  --paper:#ffffff;
  --ink:#111315;
  --ink-soft:#5b6066;
  --accent:${c.accent};

  --g-col:rgba(228,0,43,.075);     /* column field fill   (re-tint to taste) */
  --g-edge:rgba(228,0,43,.40);     /* column edge / margin line */
  --g-base:rgba(0,150,140,.34);    /* major baseline line (${lh}px) */
  --g-base-min:rgba(0,150,140,.12);/* minor baseline line (${c.baseline}px)  */
}
*{box-sizing:border-box;}
body{margin:0;background:var(--paper);color:var(--ink);
  font-family:"Inter",system-ui,sans-serif;font-size:16px;line-height:var(--lh);
  -webkit-font-smoothing:antialiased;}
img{display:block;width:100%;height:100%;object-fit:cover;}

/* ---- spread + grid scaffold (ONE source of truth) ---- */
.spread{position:relative;width:100%;}
.wrap{position:relative;max-width:var(--maxw);margin:0 auto;padding:var(--pad) var(--margin);}
.grid{display:grid;grid-template-columns:repeat(var(--cols),1fr);
  column-gap:var(--gutter);row-gap:var(--lh);}
/* a band spans all columns and re-exposes them as a subgrid so children
   align to the SAME lines as everything else on the page */
.band{grid-column:1 / -1;display:grid;grid-template-columns:subgrid;
  column-gap:var(--gutter);row-gap:var(--lh);align-items:start;}
@supports not (grid-template-columns:subgrid){
  .band{grid-template-columns:repeat(var(--cols),1fr);}
}
/* place children with: style="grid-column: <startline> / <endline>" */

/* ---- the grid OVERLAY (same content box -> columns match exactly) ---- */
.guides{position:absolute;inset:0;pointer-events:none;z-index:60;opacity:0;
  transition:opacity .26s ease;}
body.grid-on .guides{opacity:1;}
.guides .cols{position:absolute;top:0;bottom:0;left:var(--margin);right:var(--margin);
  display:grid;grid-template-columns:repeat(var(--cols),1fr);column-gap:var(--gutter);}
.guides .col{background:var(--g-col);
  box-shadow:inset 1px 0 0 var(--g-edge),inset -1px 0 0 var(--g-edge);position:relative;}
.guides .col span{position:absolute;top:${c.baseline * 4}px;left:0;right:0;text-align:center;
  font-family:"Space Mono",monospace;font-size:10px;line-height:1;color:var(--accent);}
.guides .rows{position:absolute;left:var(--margin);right:var(--margin);top:var(--pad);bottom:0;
  background-image:
    repeating-linear-gradient(to bottom,var(--g-base) 0 1px,transparent 1px var(--lh)),
    repeating-linear-gradient(to bottom,var(--g-base-min) 0 1px,transparent 1px var(--bl));}
.guides .mline{position:absolute;top:0;bottom:0;width:1px;background:var(--g-edge);}
.guides .mline.l{left:var(--margin);} .guides .mline.r{right:var(--margin);}

/* ---- vertical rhythm helpers (keep ALL spacing a multiple of --bl) ----
   line-heights for display type MUST be px multiples of --bl, never unitless,
   or the box height drifts off the baseline. Media heights = multiples of --lh
   so photo top AND bottom land on lines. */
.toggle{position:fixed;top:18px;right:18px;z-index:200;display:flex;align-items:center;gap:10px;
  background:var(--ink);color:#fff;border:none;cursor:pointer;font-family:"Space Mono",monospace;
  font-size:12px;letter-spacing:.14em;text-transform:uppercase;padding:11px 14px;}
.toggle .dot{width:9px;height:9px;border-radius:50%;background:#555;}
body.grid-on .toggle{background:var(--accent);} body.grid-on .toggle .dot{background:#fff;}`;
}

const JS = `/* toggle: button + 'G' key */
var btn=document.getElementById('gridToggle');
function setGrid(on){document.body.classList.toggle('grid-on',on);
  if(btn){btn.setAttribute('aria-pressed',on?'true':'false');
    var l=btn.querySelector('.lbl'); if(l) l.textContent=on?'Hide grid':'Show grid';}}
if(btn) btn.addEventListener('click',function(){setGrid(!document.body.classList.contains('grid-on'));});
document.addEventListener('keydown',function(e){
  if((e.key==='g'||e.key==='G')&&!e.metaKey&&!e.ctrlKey&&!e.altKey){
    setGrid(!document.body.classList.contains('grid-on'));}});

/* populate every overlay's column guides (numbered) */
document.querySelectorAll('.guides .cols').forEach(function(h){
  var n=getComputedStyle(document.documentElement).getPropertyValue('--cols').trim()||'12';
  for(var i=1;i<=parseInt(n,10);i++){var c=document.createElement('div');c.className='col';
    var s=document.createElement('span');s.textContent=i;c.appendChild(s);h.appendChild(c);}});

/* ---- OPTICAL ALIGNMENT --------------------------------------------------
   Large display glyphs carry a left side-bearing: the ink sits inside the
   layout box, so a headline whose BOX is on the column line still LOOKS
   indented (or overhangs) vs body text. Measure each display glyph's actual
   ink offset and nudge the element so its visible ink lands on the line.
   Scales with fluid type; re-runs after the webfont loads and on resize.
   Add the selector list to match your display elements. */
(function(){
  var cvs=document.createElement('canvas'),ctx=cvs.getContext('2d');
  var sel='.masthead, .numeral, .shead h2, .h2b';   /* <-- your display selectors */
  function align(){
    document.querySelectorAll(sel).forEach(function(el){
      el.style.marginLeft='0px';
      var cs=getComputedStyle(el),ch=(el.textContent||'').trim().charAt(0); if(!ch) return;
      if(cs.textTransform==='uppercase') ch=ch.toUpperCase();
      ctx.font=cs.fontStyle+' '+cs.fontWeight+' '+cs.fontSize+' '+cs.fontFamily;
      ctx.textAlign='left';
      var abl=ctx.measureText(ch).actualBoundingBoxLeft; /* +ve = ink overhangs left */
      if(isFinite(abl)) el.style.marginLeft=abl.toFixed(2)+'px'; /* ink -> on the line */
    });
  }
  if(document.fonts&&document.fonts.ready){document.fonts.ready.then(align);}
  align();
  var t;window.addEventListener('resize',function(){clearTimeout(t);t=setTimeout(align,120);});
})();`;

const BAND = `      <!-- a band: children placed by column LINE -->
      <div class="band">
        <div style="grid-column:1 / 6;"><!-- text col --></div>
        <figure style="grid-column:6 / 13;"><!-- image col (height = x --lh) --></figure>
      </div>`;

const OVERLAY = `    <div class="guides" aria-hidden="true">
      <div class="cols"></div><div class="rows"></div>
      <div class="mline l"></div><div class="mline r"></div>
    </div>`;

function build(c) {
  if (!c.scaffold) {
    return '/* ===== CSS (paste in <style>) ===== */\n' + css(c) +
      '\n\n/* ===== JS (paste in <script>, after the DOM) ===== */\n' + JS +
      '\n\n/* ===== band markup pattern ===== */\n' + BAND +
      '\n\n/* ===== per-spread overlay markup ===== */\n' + OVERLAY + '\n';
  }
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Editorial — modular grid</title>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800;900&family=Space+Mono:wght@400;700&display=swap" rel="stylesheet">
<style>
${css(c)}
</style></head>
<body>
<button class="toggle" id="gridToggle" aria-pressed="false"><span class="dot"></span><span class="lbl">Show grid</span></button>

<section class="spread">
  <div class="wrap">
    <div class="grid">
${BAND}
    </div>
${OVERLAY}
  </div>
</section>

<script>
${JS}
</script>
</body></html>`;
}

function usageError(msg) {
  process.stderr.write(`${USAGE}\ngrid-tokens.js: error: ${msg}\n`);
  process.exit(2);
}

function parseArgs(argv) {
  const cfg = { cols: 12, baseline: 8, gutter: 24, margin: 72, maxw: 1296, accent: '#e4002b', scaffold: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') { process.stdout.write(USAGE + '\n'); process.exit(0); }
    if (arg === '--scaffold') { cfg.scaffold = true; continue; }
    const m = /^--([a-z]+)(?:=(.*))?$/s.exec(arg);
    const name = m && m[1];
    if (!name || !(INT_OPTS.includes(name) || name === 'accent')) usageError(`unrecognized arguments: ${arg}`);
    let val = m[2];
    if (val === undefined) {
      if (i + 1 >= argv.length) usageError(`argument --${name}: expected one argument`);
      val = argv[++i];
    }
    if (name === 'accent') { cfg.accent = val; continue; }
    if (!/^\s*[+-]?\d+(?:_\d+)*\s*$/.test(val)) usageError(`argument --${name}: invalid int value: '${val}'`);
    cfg[name] = parseInt(val.trim().replace(/_/g, ''), 10);
  }
  return cfg;
}

function main() {
  const cfg = parseArgs(process.argv.slice(2));
  if (cfg.baseline === 0) {
    process.stderr.write('grid-tokens.js: error: --baseline must not be 0\n');
    process.exit(1);
  }
  for (const name of ['gutter', 'margin']) {
    if (cfg[name] % cfg.baseline !== 0) {
      process.stderr.write(`# WARNING: --${name} (${cfg[name]}) is not a multiple of --baseline (${cfg.baseline}); ` +
        'vertical/spacing rhythm will drift off the grid.\n');
    }
  }
  process.stdout.write(build(cfg) + '\n');
}

if (require.main === module) main();
module.exports = { build };
