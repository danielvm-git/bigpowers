#!/usr/bin/env node
// FORK-016: draft specs/tech-architecture/ui-review.yaml from repo evidence.
// The config is universal: every key has a default in the template, and this
// script fills the repo-specific ones (web package, base URL, Docker image,
// design sources, test commands). It invents nothing: a value it cannot see
// in the repo stays empty with a NEEDS OWNER comment. Pure Node, no deps.
// Identical copy in skills/audit-ux/scripts/discover-ui-review.mjs; keep in sync.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIP = new Set(['node_modules', '.git', '.next', 'dist', 'build', 'target', '.idea']);
const HERE = dirname(fileURLToPath(import.meta.url));

function listFiles(root, depth = 3) {
  const out = [];
  const walk = (dir, d) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (SKIP.has(e.name)) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) { if (d < depth) walk(full, d + 1); }
      else out.push(relative(root, full).split(sep).join('/'));
    }
  };
  walk(root, 0);
  return out;
}

const read = (root, rel) => { try { return readFileSync(join(root, rel), 'utf8'); } catch { return ''; } };
const readJson = (root, rel) => { try { return JSON.parse(read(root, rel)); } catch { return null; } };
const q = (v) => (v === '' || v == null ? "''" : JSON.stringify(String(v)));
// A framework (next/vite) marks the web app. A bare react/vue dependency does
// not: a backend package can depend on react too (ebilling's apps/api does).
const isFrameworkPkg = (pkg) => { const d = { ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) }; return 'next' in d || 'vite' in d; };
const isComponentPkg = (pkg) => { const d = { ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) }; return 'react' in d || 'vue' in d || 'svelte' in d; };

function findWeb(files, root) {
  const pkgs = files.filter((f) => f === 'package.json' || f.endsWith('/package.json'))
    .map((f) => ({ dir: f === 'package.json' ? '.' : f.slice(0, -'/package.json'.length), pkg: readJson(root, f) }))
    .filter((x) => x.pkg);
  const web = pkgs.find((x) => isFrameworkPkg(x.pkg)) ?? pkgs.find((x) => isComponentPkg(x.pkg)) ?? pkgs[0];
  return { pkgs, web };
}

function playwrightConfig(files, root) {
  const hit = files.find((f) => /playwright\.config\.(ts|js|mjs|cjs)$/.test(f));
  if (!hit) return null;
  const text = read(root, hit);
  return { file: hit, dir: hit.includes('/') ? hit.slice(0, hit.lastIndexOf('/')) : '.',
    baseURL: text.match(/baseURL:\s*['"]([^'"]+)['"]/)?.[1] ?? '',
    webServer: text.match(/webServer:\s*\{[^}]*?command:\s*['"]([^'"]+)['"]/s)?.[1] ?? '' };
}

function dockerImage(files, root) {
  for (const f of files) {
    if (f.endsWith('/playwright-docker') || f === 'playwright-docker' || f.endsWith('.sh')) {
      const m = read(root, f).match(/mcr\.microsoft\.com\/playwright:[^\s'"\\}]+/);
      if (m) return { image: m[0], file: f };
    }
  }
  return null;
}

function designSources(files, root, webDir) {
  const src = [];
  if (existsSync(join(root, 'specs/designs/design-system.md'))) src.push("  - path: specs/designs/design-system.md\n    sections: ['Direction']\n    note: 'long document; the Direction section wins'");
  if (existsSync(join(root, 'specs/tech-architecture/DESIGN_LATEST.md'))) src.push('  - path: specs/tech-architecture/DESIGN_LATEST.md');
  if (existsSync(join(root, 'DESIGN.md'))) src.push('  - path: DESIGN.md');
  for (const d of [`${webDir}/app/components/ui`, `${webDir}/src/components`, `${webDir}/components`]) {
    if (webDir !== '.' && existsSync(join(root, d))) src.push(`  - path: ${d}\n    kind: component-library`);
  }
  if (existsSync(join(root, `${webDir}/app/design-system`)) || existsSync(join(root, `${webDir}/src/pages/design-system`))) src.push('  - route: /design-system\n    kind: reference-page');
  return src;
}

function envKeys(files, root) {
  const hit = files.find((f) => /^\.env\.(example|sample|template)$/.test(f));
  if (!hit) return [];
  return read(root, hit).split('\n').map((l) => l.split('=')[0].trim())
    .filter((k) => /^(SIMPLETAX|EBILLING|APP|ADMIN|OWNER|USER|PROBE)_(.*)?(EMAIL|PASSWORD|PASS|USER)/.test(k) || /ADMIN|OWNER/.test(k) && /(EMAIL|PASSWORD|PASS|USER)/.test(k));
}

export function discover(root) {
  const files = listFiles(root);
  const { pkgs, web } = findWeb(files, root);
  const webDir = web?.dir ?? '.';
  const cfg = playwrightConfig(files, root);
  const docker = dockerImage(files, root);
  const deps = { ...(web?.pkg?.dependencies ?? {}), ...(web?.pkg?.devDependencies ?? {}) };
  const scripts = web?.pkg?.scripts ?? {};
  const needs = [];

  let baseURL = '', baseNote = '';
  if (cfg?.baseURL) { baseURL = cfg.baseURL; baseNote = `from ${cfg.file}`; }
  else if ('vite' in deps) { baseNote = 'Vite default; confirm'; needs.push('render.base_url'); }
  else if ('next' in deps) { baseNote = 'Next default; confirm'; needs.push('render.base_url'); }
  else needs.push('render.base_url');

  let start = '';
  if (cfg?.webServer) start = cfg.dir === '.' ? cfg.webServer : `cd ${cfg.dir} && ${cfg.webServer}`;
  else if (scripts.dev) start = webDir === '.' ? 'npm run dev' : `npm run dev --prefix ${webDir}`;
  else needs.push('render.start');

  const include = webDir === '.' ? "['^src/', '^app/']" : `[${JSON.stringify(`^${webDir}/`)}]`;
  const unit = webDir === '.' ? 'npm test' : `npm test --prefix ${webDir}`;
  let e2e = '';
  const wrapper = files.find((f) => f.endsWith('/playwright-docker') || f === 'playwright-docker');
  if (wrapper) e2e = wrapper.includes('/') ? `cd ${wrapper.slice(0, wrapper.lastIndexOf('/'))} && ./playwright-docker test` : './playwright-docker test';
  else if (scripts.e2e) e2e = webDir === '.' ? 'npm run e2e' : `npm run e2e --prefix ${webDir}`;
  else { const probe = files.find((f) => f.endsWith('.sh') && /probe/i.test(f) && read(root, f).includes('playwright:')); if (probe) { e2e = `bash ${probe}`; needs.push(`tests.e2e (probe script ${probe} takes its own BASE_URL argument)`); } }
  const preflight = existsSync(join(root, 'scripts/clean-preflight.sh')) ? 'bash scripts/clean-preflight.sh'
    : existsSync(join(root, 'scripts/preflight.sh')) ? 'bash scripts/preflight.sh' : 'npm test && npm run lint && npm run build';
  const locale = files.some((f) => /(^|\/)i18n\/hu(\/|$)|(^|\/)locales\/hu(\/|$)/.test(f)) ? 'hu' : 'en';
  const keys = envKeys(files, root);
  if (!keys.length) needs.push('render.auth_command (no admin/owner env keys seen)');
  const srcs = designSources(files, root, webDir);

  const L = [];
  L.push('# ui-review.yaml — universal template (FORK-016). Missing key = default below.');
  L.push('# Generated by scripts/discover-ui-review.mjs; edit only the NEEDS OWNER lines and repo facts.');
  L.push('# audit-ui and audit-ux read this one file. audit-ux adds only the ux: block.');
  L.push('version: 1', '', 'ui_paths:', `  include: ${include}`, "  exclude: ['\\.test\\.', '\\.spec\\.', '/__tests__/', '\\.stories\\.']", "  extensions: 'css|scss|less|tsx|jsx|vue|svelte|html|astro'", '');
  L.push('design_sources:');
  if (srcs.length) L.push(...srcs); else L.push('  []  # none found: fall back to sibling pages of the same kind');
  L.push('', 'surfaces:', "  - match: '^/$'", '    profile: marketing', "    read: 'marketing · <who chooses the product> · <mood>'", "  - match: '.*'", '    profile: product-ui', "    read: 'product-ui · <who works in the app> · <mood>'", '', 'exemptions: []', 'route_map: {}', 'route_samples: {}', '');
  L.push('render:');
  if (baseNote) L.push(`  # base_url: ${baseNote}`);
  if (!baseURL && !baseNote) L.push('  # NEEDS OWNER: no playwright config baseURL seen');
  L.push(`  base_url: ${q(baseURL)}`);
  L.push(`  start: ${q(start)}`);
  L.push('  widths: [320, 375, 768, 1024, 1440]', '  themes: [light]', "  theme_attr: ''");
  L.push('  storage_state: .audit-ux/owner.json');
  if (keys.length) L.push(`  # auth_command: sign in with the env keys seen: ${keys.join(', ')} (never put values here)`);
  L.push('  # NEEDS OWNER: the sign-in command that writes storage_state');
  L.push('  auth_command: ');
  L.push(`  runner: ${docker ? 'docker' : 'local'}`);
  L.push(`  docker_image: ${docker ? q(docker.image) : "''  # no Playwright Docker wrapper found"}`);
  L.push('  sample_routes: []', '  artifacts_dir: .audit-ui', '');
  L.push('code_checks:', '  base_ref: origin/main', "  exclude: ['globals\\.css$', 'tokens\\.css$']", "  rules_file: ''", '');
  L.push('priority_overrides: {}', '');
  L.push('tests:', `  unit: ${q(unit)}`, `  e2e: ${q(e2e)}`, `  preflight: ${q(preflight)}`, '  style_examples: []', '');
  L.push('packs: {}', '');
  L.push('# audit-ux (FORK-015): ux-only keys. Defaults apply when a key is absent.');
  L.push('ux:', '  personas: specs/product/PERSONAS.yaml', '  decisions: specs/product/ux-decisions.md', '  glossary: ', '  api: /api/', '  artifacts_dir: .audit-ux', `  locale: ${locale}  # ${locale === 'hu' ? 'detected i18n/hu' : 'default; set hu for Hungarian formats and collation'}`);
  L.push('  budget:', '    agent_steps: 60', '    delta_steps: 20', '    delta_minutes: 10', '    machine_minutes: 30');
  L.push('  tenants: {}', '  roles: {}', '  entities: {}', '  never: []', '  outbound: {}', "  log: ''", '  siblings: {}', '  fields: {}', '', '# One-time repo setup (references/SETUP.md). audit-ux stops without status: done.',
  'setup:', '  status: pending', "  date: ''", "  by: ''");
  return { yaml: L.join('\n') + '\n', needsOwner: needs };
}

function selfTest() {
  const fx = (name) => join(HERE, '..', 'fixtures', 'discover', name);
  const checks = [];
  const m2m = discover(fx('m2m')).yaml;
  checks.push(['m2m docker runner', m2m.includes('runner: docker')]);
  checks.push(['m2m noble image', m2m.includes('mcr.microsoft.com/playwright:v1.63.0-noble')]);
  checks.push(['m2m base_url', m2m.includes('base_url: "http://localhost:5173"')]);
  checks.push(['m2m ui_paths', m2m.includes(`include: [${JSON.stringify('^frontend/')}]`)]);
  checks.push(['m2m e2e wrapper', m2m.includes('playwright-docker')]);
  checks.push(['m2m start', m2m.includes('cd frontend && npm run dev')]);
  const eb = discover(fx('ebilling-like')).yaml;
  checks.push(['eb docker runner', eb.includes('runner: docker')]);
  checks.push(['eb jammy image', eb.includes('mcr.microsoft.com/playwright:v1.63.0-jammy')]);
  checks.push(['eb ui_paths', eb.includes(`include: [${JSON.stringify('^apps/web/')}]`)]);
  checks.push(['eb design doc', eb.includes('specs/designs/design-system.md')]);
  checks.push(['eb base_url needs owner', eb.includes('NEEDS OWNER')]);
  const bad = checks.filter(([, ok]) => !ok);
  if (bad.length) { console.error('discover self-test FAILED:\n' + bad.map(([n]) => '  - ' + n).join('\n')); process.exit(1); }
  console.log(`discover self-test: ${checks.length}/${checks.length} passed`);
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) return selfTest();
  const rootIdx = args.indexOf('--root');
  const root = rootIdx >= 0 ? args[rootIdx + 1] : process.cwd();
  const { yaml, needsOwner } = discover(root);
  const outIdx = args.indexOf('--out');
  if (outIdx >= 0) {
    const out = args[outIdx + 1];
    if (existsSync(out) && !args.includes('--force')) { console.error(`discover: ${out} exists; refusing to overwrite (use --force)`); process.exit(2); }
    writeFileSync(out, yaml);
    console.log(`discover: wrote ${out}`);
  } else process.stdout.write(yaml);
  if (needsOwner.length) console.error('discover: NEEDS OWNER — ' + needsOwner.join('; '));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
