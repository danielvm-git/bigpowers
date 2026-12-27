// FORK-014: probe-ui.mjs --self-test. Renders the two fixtures with the real
// pipeline: every rule in EXPECTED fires on probe-positive.html, and nothing at any
// priority fires on probe-negative.html (a hit there means a rule became noisy).
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { compareInventory, compareStyles } from './compare.mjs';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'fixtures');
const EXPECTED = [
  'U-VIS-1', 'U-VIS-2', 'U-VIS-4', 'U-VIS-5', 'U-FIT-1', 'U-FIT-3', 'U-FIT-5', 'U-CLR-1', 'U-CLR-2',
  'U-CTL-6', 'U-CTL-7', 'U-CTL-9', 'U-FOC-1', 'U-FOC-7', 'U-TXT-1', 'U-TXT-3', 'U-SPC-2', 'U-SPC-3',
  'U-SPC-5', 'U-STR-4', 'U-HON-4',
];

const rulesFor = (report, file) => new Set(report.runs.filter((r) => r.url.endsWith(file)).flatMap((r) => r.findings.map((f) => f.rule)));

function checkCompare() {
  const before = { '/': { links: ['/a A', '/b B', '/b B'], forms: [], fields: ['input[name=q][type=text]'], testids: ['row'], headings: ['H1 Invoices'], buttons: ['Save'] } };
  const after = { '/': { links: ['/a A', '/b B'], forms: [], fields: ['input[name=q][type=text]'], testids: [], headings: ['H1 Bills'], buttons: ['Save'] } };
  const keep = compareInventory(before, after).map((f) => f.rule).sort().join(',');
  const sample = (radius, element = 'button') => ({ kind: 'button/filled', element, props: { borderRadius: radius } });
  const siblings = ['a', 'b', 'c', 'd'].map((e) => sample('8px', `button "${e}"`));
  const house = compareStyles(siblings, [sample('4px', 'button "new"'), sample('4px', 'button "a"'), sample('8px')], '/');
  const fails = [];
  if (keep !== 'U-KEEP-1,U-KEEP-1,U-KEEP-2') fails.push(`compareInventory gave ${keep}`);
  if (house.length !== 1 || house[0].rule !== 'U-CON-1') fails.push(`compareStyles gave ${JSON.stringify(house)}`);
  return fails;
}

function checkProbe(report) {
  const fails = [];
  const positive = rulesFor(report, 'probe-positive.html');
  for (const id of EXPECTED) if (!positive.has(id)) fails.push(`${id} did not fire on probe-positive.html`);
  const noisy = report.runs.filter((r) => r.url.endsWith('probe-negative.html')).flatMap((r) => r.findings.map((f) => `${r.width}px ${f.rule} ${f.element}: ${f.evidence}`));
  fails.push(...noisy.map((n) => `noise on probe-negative.html: ${n}`));
  if (report.routeErrors.length) fails.push(`route errors: ${JSON.stringify(report.routeErrors)}`);
  return fails;
}

export async function runSelfTest(probeAll, parseOptions) {
  const out = mkdtempSync(join(tmpdir(), 'audit-ui-selftest-'));
  try {
    const argv = ['--base', pathToFileURL(`${FIXTURES}/`).href, '--routes', 'probe-positive.html,probe-negative.html', '--widths', '375,1280', '--text-spacing', '--out', out];
    await probeAll(parseOptions(argv));
    const fails = [...checkCompare(), ...checkProbe(JSON.parse(readFileSync(join(out, 'probe.json'), 'utf8')))];
    for (const f of fails) console.error(`FAIL: ${f}`);
    console.log(fails.length ? `probe-ui self-test: ${fails.length} failure(s)` : 'probe-ui self-test: PASS');
    return fails.length ? 1 : 0;
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}
