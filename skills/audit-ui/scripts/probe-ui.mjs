#!/usr/bin/env node
// FORK-014: audit-ui rendered probe. Renders each changed route at each width and
// theme, measures layout and access rules in the page, walks keyboard focus, and
// writes probe.json plus full-page screenshots for the screenshot review.
// Rules: ../references/RULES-UNIVERSAL.md. Usage and JSON shape: ../REFERENCE.md.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadPlaywright, launchBrowser, ProbeSetupError } from './lib/browser.mjs';
import { settlePage, applyTheme, injectChecks, runPageChecks, textSpacingPass, forcedColoursShot, watchErrors, shotPath } from './lib/capture.mjs';
import { walkFocus } from './lib/focus-walk.mjs';
import { compareInventory, compareStyles } from './lib/compare.mjs';
import { runSelfTest } from './lib/self-test.mjs';

const VIEWPORT_HEIGHT = 900;
const NAV_TIMEOUT_MS = 45000;
const EXIT_SETUP = 2;
const EXIT_ROUTES = 3;
const DEFAULTS = { widths: '320,375,768,1024,1440', themes: 'light', out: 'audit-ui-probe', wait: '0' };

class ProbeArgError extends Error {}

const USAGE = `usage: probe-ui.mjs --base <url> --routes </a,/b> [--widths ${DEFAULTS.widths}] [--themes light,dark]
       [--theme-attr <data-theme|class>] [--storage-state <file>] [--out <dir>] [--wait <ms>]
       [--sample </x,/y>] [--compare <before probe.json>] [--text-spacing] [--forced-colors] [--no-focus]
       probe-ui.mjs --self-test`;

const listOf = (v) => String(v).split(',').map((s) => s.trim()).filter(Boolean);

const widthsOf = (v) => listOf(v).map((w) => {
  const n = Number(w);
  if (!Number.isInteger(n) || n < 200) throw new ProbeArgError(`--widths: '${w}' is not a CSS width; expected integers of 200 or more, e.g. 320,1440`);
  return n;
});

const SWITCHES = ['text-spacing', 'forced-colors', 'no-focus', 'self-test'];
const VALUED = ['base', 'routes', 'widths', 'themes', 'theme-attr', 'storage-state', 'out', 'wait', 'sample', 'compare'];

// A typo such as --width must fail loudly: a silently ignored flag probes the wrong widths.
function readArgs(argv) {
  const raw = { ...DEFAULTS };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i].replace(/^--/, '');
    if (!argv[i].startsWith('--') || ![...SWITCHES, ...VALUED].includes(key)) throw new ProbeArgError(`unknown argument '${argv[i]}'`);
    if (SWITCHES.includes(key)) { raw[key] = true; continue; }
    const value = argv[(i += 1)];
    if (value === undefined || value.startsWith('--')) throw new ProbeArgError(`--${key} needs a value (got '${value ?? ''}')`);
    raw[key] = value;
  }
  return raw;
}

function parseOptions(argv) {
  const raw = readArgs(argv);
  if (raw['self-test']) return { selfTest: true };
  if (!raw.base || !raw.routes) throw new ProbeArgError(`--base and --routes are required (got base='${raw.base ?? ''}', routes='${raw.routes ?? ''}')`);
  return {
    base: raw.base, routes: listOf(raw.routes), widths: widthsOf(raw.widths).sort((a, b) => a - b), themes: listOf(raw.themes),
    themeAttr: raw['theme-attr'], storageState: raw['storage-state'], out: resolve(raw.out), wait: Number(raw.wait) || 0,
    sample: raw.sample ? listOf(raw.sample) : [], compare: raw.compare, textSpacing: Boolean(raw['text-spacing']),
    forcedColors: Boolean(raw['forced-colors']), focus: !raw['no-focus'],
  };
}

const contextOptions = (opts, theme) => ({
  viewport: { width: opts.widths[0], height: VIEWPORT_HEIGHT },
  colorScheme: theme === 'dark' ? 'dark' : 'light',
  // End states, not mid-animation frames, so a measurement never races a transition.
  reducedMotion: 'reduce',
  bypassCSP: true,
  ...(opts.storageState ? { storageState: opts.storageState } : {}),
});

const focusWidth = (widths) => widths.find((w) => w >= 1024) ?? widths[widths.length - 1];

async function openRoute(page, opts, route, width, theme) {
  await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
  const url = new URL(route, opts.base).href;
  const res = await page.goto(url, { waitUntil: 'load', timeout: NAV_TIMEOUT_MS });
  if (res && res.status() >= 400) throw new Error(`HTTP ${res.status()} for ${url}`);
  await settlePage(page, opts.wait);
  await applyTheme(page, opts.themeAttr, theme);
  await injectChecks(page);
  return url;
}

async function probeOne(page, errors, opts, run) {
  const { route, width, theme, primary } = run;
  errors.reset();
  const url = await openRoute(page, opts, route, width, theme);
  const checked = await runPageChecks(page);
  const screenshot = shotPath(opts.out, route, width, theme);
  await page.screenshot({ path: screenshot, fullPage: true });
  const extra = [];
  if (primary && opts.focus && width === focusWidth(opts.widths)) extra.push(...(await walkFocus(page)).findings);
  if (primary && opts.forcedColors && width === focusWidth(opts.widths)) await forcedColoursShot(page, shotPath(opts.out, route, width, theme, '__forced'));
  if (primary && opts.textSpacing && width === opts.widths[0]) extra.push(...(await textSpacingPass(page, checked.findings)));
  return { route, url, width, theme, screenshot, unknownBackgrounds: checked.unknownBackgrounds, counts: checked.counts, findings: [...checked.findings, ...extra, ...errors.findings()] };
}

const pageData = (page, fn) => page.evaluate(fn === 'inventory' ? () => globalThis.__auditUi.inventory() : () => globalThis.__auditUi.styleSample());

async function probeTheme(browser, opts, theme, report) {
  const context = await browser.newContext(contextOptions(opts, theme));
  const page = await context.newPage();
  const errors = watchErrors(page);
  const primary = theme === opts.themes[0];
  for (const route of opts.routes) {
    for (const width of opts.widths) {
      try {
        report.runs.push(await probeOne(page, errors, opts, { route, width, theme, primary }));
        if (primary && width === focusWidth(opts.widths)) report.inventory[route] = await pageData(page, 'inventory');
        if (primary && width === focusWidth(opts.widths) && opts.sample.length) report.styles[route] = await pageData(page, 'styles');
      } catch (err) {
        report.routeErrors.push({ route, width, theme, error: String(err.message).split('\n')[0] });
      }
    }
  }
  if (primary && opts.sample.length) await sampleSiblings(page, opts, report);
  await context.close();
}

async function sampleSiblings(page, opts, report) {
  const width = focusWidth(opts.widths);
  const siblings = [];
  for (const route of opts.sample) {
    await openRoute(page, opts, route, width, opts.themes[0]);
    siblings.push(...(await pageData(page, 'styles')));
  }
  report.houseStyle = opts.routes.flatMap((route) => compareStyles(siblings, report.styles[route] || [], route));
}

function summarise(report) {
  const all = [...report.runs.flatMap((r) => r.findings), ...(report.houseStyle || []), ...(report.keep || [])];
  report.summary = { P0: 0, P1: 0, P2: 0 };
  for (const f of all) report.summary[f.priority] = (report.summary[f.priority] || 0) + 1;
  return report.summary;
}

async function probeAll(opts) {
  mkdirSync(opts.out, { recursive: true });
  const report = { tool: 'audit-ui probe', version: 1, base: opts.base, startedAt: new Date().toISOString(), widths: opts.widths, themes: opts.themes, runs: [], inventory: {}, styles: {}, routeErrors: [] };
  const browser = await launchBrowser(await loadPlaywright());
  try {
    for (const theme of opts.themes) await probeTheme(browser, opts, theme, report);
  } finally {
    await browser.close();
  }
  if (opts.compare) report.keep = compareInventory(JSON.parse(readFileSync(opts.compare, 'utf8')).inventory, report.inventory);
  const s = summarise(report);
  writeFileSync(join(opts.out, 'probe.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`probe-ui: ${opts.routes.length} route(s), ${opts.widths.length} width(s), ${opts.themes.length} theme(s): P0=${s.P0} P1=${s.P1} P2=${s.P2}, ${report.routeErrors.length} route error(s)`);
  console.log(`report: ${join(opts.out, 'probe.json')}`);
  if (report.routeErrors.length) console.error('  remediation: start the app, check --base is reachable from where the probe runs, and fix the route map');
  return report.routeErrors.length ? EXIT_ROUTES : 0;
}

async function main() {
  const opts = parseOptions(process.argv.slice(2));
  process.exitCode = opts.selfTest ? await runSelfTest(probeAll, parseOptions) : await probeAll(opts);
}

main().catch((err) => {
  if (err instanceof ProbeArgError) console.error(`probe-ui: ${err.message}\n  remediation: fix the flag; the accepted flags are:\n${USAGE}`);
  else if (err instanceof ProbeSetupError) console.error(`probe-ui: ${err.message}`);
  else console.error(`probe-ui: ${err.stack || err}\n  remediation: check --base is reachable from this machine and the routes exist`);
  process.exitCode = EXIT_SETUP;
});
