// FORK-015: find Playwright and start a browser for walk.mjs and replay.mjs.
// Copied from audit-ui/scripts/lib/browser.mjs (FORK-014) on purpose: each skill
// installs on its own, so no skill imports another skill's scripts.
// Playwright is never bundled: the project (or its Docker image) brings its own.
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULES = ['playwright', 'playwright-core'];

export class SetupError extends Error {
  constructor(problem, remediation) {
    super(`${problem}\n  remediation: ${remediation}`);
    this.name = 'SetupError';
  }
}

// AUDIT_UX_PLAYWRIGHT (or audit-ui's AUDIT_UI_PLAYWRIGHT) names a directory where
// `npm i playwright` ran; then the working directory; then this skill's own tree.
const searchRoots = () => [process.env.AUDIT_UX_PLAYWRIGHT, process.env.AUDIT_UI_PLAYWRIGHT, process.cwd(), HERE].filter(Boolean);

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
  throw new SetupError(
    `playwright not found from ${searchRoots().join(', ')}`,
    'run `npm i playwright` in the working directory, or set AUDIT_UX_PLAYWRIGHT to a directory that has it',
  );
}

const launchAttempts = () => {
  const root = typeof process.getuid === 'function' && process.getuid() === 0;
  const args = root ? ['--no-sandbox', '--disable-dev-shm-usage'] : [];
  const chrome = process.env.AUDIT_UX_CHROME ?? process.env.AUDIT_UI_CHROME;
  return chrome ? [{ executablePath: chrome, args }] : [{ args }, { channel: 'chrome', args }];
};

export async function launchBrowser(pw, headless = true) {
  const errors = [];
  for (const opts of launchAttempts()) {
    try {
      return await pw.chromium.launch({ headless, ...opts });
    } catch (err) {
      errors.push(String(err.message).split('\n')[0]);
    }
  }
  throw new SetupError(
    `no browser could start (${errors.join(' | ')})`,
    'run `npx playwright install chromium`, or set AUDIT_UX_CHROME to a Chrome binary',
  );
}
