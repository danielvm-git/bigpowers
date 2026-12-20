#!/usr/bin/env node
// story: BUG-2026-11-03-atomic-yaml-writes
'use strict';
/*
 * Regression guard for in-place YAML/JSON truncation (#181). Replaces test-atomic-writes.sh.
 *
 * writeFileSync(file, text) truncates the destination, then streams the new bytes. A reader in that
 * window sees a half file and dies with a YAML parse error. The fix writes a same-directory temp file,
 * fsyncs it and renames it over the target.
 *
 *   (a) anti-vacuity: the truncating shape IS observable by a concurrent reader
 *   (b) writeTextAtomic is never observable half-written
 *   (c) static guard: the runtime state writers use the helper, not bare writes
 *
 * Run: node scripts/test-atomic-writes.js
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const KEYS = 400000;
const ITERATIONS = 8;
const ATTEMPTS = 3;
const PAYLOAD = Array.from({ length: KEYS }, (_, i) => `key_${i}: ${'x'.repeat(40)}\n`).join(''); // ~19 MB
const EXPECTED = Buffer.byteLength(PAYLOAD);

// The writer runs in its own PROCESS, so the reader below is never starved by it.
const PRODUCER = `
const fs = require('fs');
const { writeTextAtomic } = require(process.argv[1]);
const [, , mode, target, keys, iterations] = process.argv;
const payload = Array.from({ length: Number(keys) }, (_, i) => 'key_' + i + ': ' + 'x'.repeat(40) + '\\n').join('');
for (let i = 0; i < Number(iterations); i += 1) {
  if (mode === 'plain') fs.writeFileSync(target, payload);
  else writeTextAtomic(target, payload);
}`;

/**
 * Count samples where a reader saw a size that is neither final nor "file missing". Sampling the size
 * instead of parsing is what makes the control reliable: a 19 MB write keeps the truncate window open
 * for milliseconds, so a poller always lands in it, while rename() swaps the inode and never shows an
 * intermediate size at all.
 */
async function partialSamples(mode) {
  let partial = 0;
  for (let attempt = 0; attempt < ATTEMPTS && partial === 0; attempt += 1) {
    const target = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'atomic-race-')), 'state.yaml');
    fs.writeFileSync(target, PAYLOAD);
    const child = spawn(process.execPath, ['-e', PRODUCER, path.join(ROOT, 'scripts', 'lib', 'py-compat.js'), mode, target, String(KEYS), String(ITERATIONS)], { stdio: 'inherit' });
    let done = false;
    child.on('exit', () => { done = true; });
    while (!done) {
      let size = -1;
      try { size = fs.statSync(target).size; } catch { /* mid-rename on some filesystems */ }
      if (size !== EXPECTED && size !== -1) partial += 1;
      await new Promise((resolve) => setImmediate(resolve));
    }
  }
  return partial;
}

// The files that hold live spec state may not write bare. Fixtures, one-off patchers and test
// harnesses may.
const WATCHED = [
  'scripts/lib/bp-yaml.js',
  'scripts/sync-bugs-registry.sh',
  'scripts/lib/trace-stories.js',
  'scripts/lib/trace-render.js',
  'scripts/lib/py-compat.js',
  'scripts/lib/blind-spots.js',
  'scripts/lib/run-benchmark.js',
  'scripts/okf-add-references.js',
];
// A bare truncating write, minus temp-file targets (the helper itself writes its temp file).
const BARE_WRITE = /writeFileSync\(|\.write_text\(|\.open\(["']w["']\)|open\([^)]*["']w["']\)/;
const ALLOWED = /atomic_write|writeTextAtomic|\.tmp|tmp_name|writeFileSync\((tmp|fd)\b/;

function bareWrites() {
  const hits = [];
  for (const rel of WATCHED) {
    const file = path.join(ROOT, rel);
    if (!fs.existsSync(file)) continue;
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (BARE_WRITE.test(line) && !ALLOWED.test(line)) hits.push(`${rel}:${i + 1}: ${line.trim()}`);
    });
  }
  return hits;
}

async function main() {
  let failed = 0;
  const check = (ok, pass, fail) => {
    console.log(`  ${ok ? 'PASS' : 'FAIL'} ${ok ? pass : fail}`);
    if (!ok) failed += 1;
  };
  console.log('=== test-atomic-writes.js ===');

  const plain = await partialSamples('plain');
  const atomic = await partialSamples('atomic');
  check(plain > 0, `(a) plain writeFileSync exposes a partial file (${plain} samples)`, '(a) plain writeFileSync was never caught: the harness cannot see the race');
  check(atomic === 0, '(b) writeTextAtomic: 0 partial samples', `(b) writeTextAtomic exposed ${atomic} partial samples`);

  const hits = bareWrites();
  check(hits.length === 0, `(c) all ${WATCHED.length} watched state writers use writeTextAtomic`, `(c) truncating writes still in state writers:\n${hits.join('\n')}`);

  console.log(`${3 - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main();
