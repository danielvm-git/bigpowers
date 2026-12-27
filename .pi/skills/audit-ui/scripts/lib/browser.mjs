// FORK-014: find Playwright and start a browser for probe-ui.mjs.
// Playwright is never bundled: a project (or the Docker image it probes from) brings
// its own, so the probe uses the same browser build as the project's e2e tests.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULES = ['playwright', 'playwright-core'];
const IN_PAGE = ['page-common.js', 'page-layout.js', 'page-a11y.js'];

export class ProbeSetupError extends Error {
  constructor(problem, remediation) {
    super(`${problem}\n  remediation: ${remediation}`);
    this.name = 'ProbeSetupError';
  }
}

// AUDIT_UI_PLAYWRIGHT names a directory where `npm i playwright` ran; then the
// working directory; then the skill's own tree (a maintainer checkout).
const searchRoots = () => [process.env.AUDIT_UI_PLAYWRIGHT, process.cwd(), HERE].filter(Boolean);

export async function loadPlaywright() {
  for (const root of searchRoots()) {
    const req = createRequire(join(root, 'noop.js'));
    for (const name of MODULES) {
      try {
        const mod = await import(pathToFileURL(req.resolve(name)).href);
        return mod.default ?? mod;
      } catch { /* try the next root or module name */ }
    }
  }
  throw new ProbeSetupError(
    `playwright not found from ${searchRoots().join(', ')}`,
    'run `npm i playwright` in the working directory, or set AUDIT_UI_PLAYWRIGHT to a directory that has it',
  );
}

const launchAttempts = () => {
  const root = typeof process.getuid === 'function' && process.getuid() === 0;
  const args = root ? ['--no-sandbox', '--disable-dev-shm-usage'] : [];
  const chrome = process.env.AUDIT_UI_CHROME;
  return chrome ? [{ executablePath: chrome, args }] : [{ args }, { channel: 'chrome', args }];
};

export async function launchBrowser(pw) {
  const errors = [];
  for (const opts of launchAttempts()) {
    try {
      return await pw.chromium.launch({ headless: true, ...opts });
    } catch (err) {
      errors.push(String(err.message).split('\n')[0]);
    }
  }
  throw new ProbeSetupError(
    `no browser could start (${errors.join(' | ')})`,
    'run `npx playwright install chromium`, or set AUDIT_UI_CHROME to a Chrome binary',
  );
}

export const inPageSource = () => IN_PAGE.map((f) => readFileSync(join(HERE, f), 'utf8')).join('\n;\n');
