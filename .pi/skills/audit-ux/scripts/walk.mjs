#!/usr/bin/env node
// FORK-015: the agent's step driver for audit-ux. `serve` keeps one browser and one
// page open where Playwright runs (locally, or inside the repo's Docker image);
// `do` sends one action or a batch and prints what the page shows now. Every
// successful action is appended to recording.jsonl, which the machine passes replay.
// The driver judges nothing: the agent reads the result and decides the next step.
// Commands and the reply shape: ../REFERENCE.md § Driver.
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';
import { loadPlaywright, launchBrowser, SetupError } from './lib/browser.mjs';
import { ActionError, checkStep, fieldMeta, locate, perform } from './lib/actions.mjs';
import { appendStep } from './lib/recording.mjs';
import { settle, watchPage } from './lib/oracles.mjs';

const SNAPSHOT_CHARS = 8000;
const USAGE = `usage: walk.mjs serve --base <url> --out <dir> [--storage <file>] [--locale hu] [--width 1280] [--height 900] [--host 127.0.0.1] [--port 0] [--headed]
       walk.mjs do --out <dir> [--connect host:port] '<action JSON | [actions] | {"actions":[...],"path":"H1","shot":true}>'
       walk.mjs stop --out <dir> [--connect host:port]`;

class ArgError extends Error {}

function readArgs(argv) {
  const [cmd, ...rest] = argv;
  const opts = { _: [] };
  for (let i = 0; i < rest.length; i += 1) {
    if (!rest[i].startsWith('--')) { opts._.push(rest[i]); continue; }
    const key = rest[i].slice(2);
    if (key === 'headed') { opts.headed = true; continue; }
    const value = rest[(i += 1)];
    if (value === undefined) throw new ArgError(`--${key} needs a value`);
    opts[key] = value;
  }
  if (!['serve', 'do', 'stop'].includes(cmd)) throw new ArgError(`unknown command '${cmd ?? ''}'`);
  if (!opts.out) throw new ArgError('--out <dir> is required: the driver keeps driver.json, recording.jsonl and shots there');
  return { cmd, opts: { ...opts, out: resolve(opts.out) } };
}

// ---- serve ---------------------------------------------------------------

function snapshotText(page, full) {
  return page.locator('body').ariaSnapshot({ timeout: 5000 })
    .catch(() => page.evaluate(() => document.body?.innerText ?? ''))
    .then((s) => (full || s.length <= SNAPSHOT_CHARS ? s : `${s.slice(0, SNAPSHOT_CHARS)}\n… (${s.length - SNAPSHOT_CHARS} more characters; send "full": true)`));
}

async function withMeta(page, action) {
  if (action.op === 'fill') return { ...action, meta: await fieldMeta(locate(page, action.target)) };
  if (action.op !== 'fillForm') return action;
  const fields = [];
  for (const f of action.fields) fields.push({ ...f, meta: await fieldMeta(locate(page, f.target)) });
  return { ...action, fields };
}

async function runAction(state, action) {
  const { page, ev, base } = state;
  checkStep(action, 'do');
  if (action.op === 'mark') { state.path = action.path ?? state.path; appendStep(state.recording, { op: 'mark', path: state.path, ts: Date.now() }); return { op: 'mark', ok: true }; }
  if (action.op === 'shot') { const file = join(state.out, 'shots', `step-${state.n}.png`); await page.screenshot({ path: file, fullPage: true }); return { op: 'shot', ok: true, shot: file }; }
  if (action.op === 'snapshot') return { op: 'snapshot', ok: true };
  const t0 = Date.now();
  const enriched = await withMeta(page, action);
  state.dialogPolicy = action.dialog === 'accept' ? 'accept' : 'dismiss';
  await perform(page, action, base);
  await settle(page, ev);
  const requests = ev.responses.filter((r) => r.at >= t0).map(({ method, path, status }) => ({ method, path, status }));
  state.n += 1;
  appendStep(state.recording, { n: state.n, path: state.path, ...enriched, dialog: undefined, at: page.url(), requests, ms: Date.now() - t0, ts: Date.now() });
  return { op: action.op, n: state.n, ok: true, ms: Date.now() - t0 };
}

async function runBatch(state, body) {
  const actions = Array.isArray(body) ? body : body.actions ?? [body];
  if (body.path) state.path = body.path;
  const t0 = Date.now();
  const steps = [];
  let error = null;
  for (const action of actions) {
    try { steps.push(await runAction(state, action)); } catch (err) {
      error = String(err.message).split('\n')[0];
      steps.push({ op: action?.op, ok: false, error });
      break;
    }
  }
  const { page, ev } = state;
  const reply = { ok: !error, error, path: state.path, steps, url: page.url(), title: await page.title().catch(() => ''),
    snapshot: await snapshotText(page, body.full), errors: ev.errors.splice(0), console: ev.console.splice(0),
    dialogs: ev.dialogs.splice(0), requests: ev.responses.filter((r) => r.at >= t0).map(({ method, path, status }) => ({ method, path, status })) };
  if (body.shot) { reply.shot = join(state.out, 'shots', `step-${state.n}.png`); await page.screenshot({ path: reply.shot, fullPage: true }).catch(() => {}); }
  return reply;
}

function existingSteps(file) {
  return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter((l) => l.includes('"n":')).length : 0;
}

async function serve(opts) {
  if (!opts.base) throw new ArgError('serve needs --base <url>');
  mkdirSync(join(opts.out, 'shots'), { recursive: true });
  const pw = await loadPlaywright();
  const browser = await launchBrowser(pw, !opts.headed);
  const context = await browser.newContext({ baseURL: opts.base, locale: opts.locale === 'hu' ? 'hu-HU' : opts.locale,
    viewport: { width: Number(opts.width) || 1280, height: Number(opts.height) || 900 }, ...(opts.storage ? { storageState: opts.storage } : {}) });
  const page = await context.newPage();
  const recording = join(opts.out, 'recording.jsonl');
  const state = { page, base: opts.base, out: opts.out, recording, path: 'H1', n: existingSteps(recording), dialogPolicy: 'dismiss' };
  state.ev = watchPage(page);
  page.removeAllListeners('dialog');
  page.on('dialog', (d) => { state.ev.dialogs.push({ type: d.type(), message: d.message().slice(0, 200), handled: state.dialogPolicy }); (state.dialogPolicy === 'accept' ? d.accept() : d.dismiss()).catch(() => {}); });
  const token = randomBytes(12).toString('hex');
  const server = createServer((req, res) => handleRequest(req, res, state, token, async () => { server.close(); await browser.close(); process.exit(0); }));
  server.listen(Number(opts.port) || 0, opts.host ?? '127.0.0.1', () => {
    const info = { host: opts.host ?? '127.0.0.1', port: server.address().port, token, pid: process.pid, base: opts.base };
    writeFileSync(join(opts.out, 'driver.json'), `${JSON.stringify(info)}\n`);
    process.stdout.write(`walk: serving ${opts.base} on ${info.host}:${info.port}; recording to ${recording}\n`);
  });
}

function handleRequest(req, res, state, token, stop) {
  const reply = (status, obj) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(`${JSON.stringify(obj)}\n`); };
  if (req.headers['x-walk-token'] !== token) return reply(403, { ok: false, error: 'wrong or missing token; read it from driver.json' });
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', async () => {
    if (req.url === '/stop') { reply(200, { ok: true, stopped: true }); return stop(); }
    try { reply(200, await runBatch(state, JSON.parse(raw || '{}'))); } catch (err) {
      reply(400, { ok: false, error: String(err.message).split('\n')[0] });
    }
  });
}

// ---- client ----------------------------------------------------------------

function driverInfo(opts) {
  const file = join(opts.out, 'driver.json');
  if (!existsSync(file)) throw new SetupError(`no driver at ${file}`, 'start it first: walk.mjs serve --base <url> --out <dir> &');
  const info = JSON.parse(readFileSync(file, 'utf8'));
  if (opts.connect) [info.host, info.port] = opts.connect.split(':');
  return info;
}

async function call(opts, route, body) {
  const info = driverInfo(opts);
  const res = await fetch(`http://${info.host}:${info.port}${route}`, { method: 'POST', headers: { 'x-walk-token': info.token, 'content-type': 'application/json' }, body });
  process.stdout.write(await res.text());
  return res.ok;
}

async function main() {
  const { cmd, opts } = readArgs(process.argv.slice(2));
  if (cmd === 'serve') return serve(opts);
  if (cmd === 'stop') return call(opts, '/stop', '{}');
  const body = opts.file ? readFileSync(opts.file, 'utf8') : opts._.join(' ');
  if (!body.trim()) throw new ArgError('do needs an action, e.g. \'{"op":"goto","url":"/clients"}\'');
  JSON.parse(body);
  const ok = await call(opts, '/do', body);
  if (!ok) process.exitCode = 1;
}

main().catch((err) => {
  const usage = err instanceof ArgError || err instanceof SyntaxError;
  process.stderr.write(`walk: ${err.message}${usage ? `\n${USAGE}` : ''}\n`);
  process.exit(err instanceof SetupError || err instanceof ActionError ? 2 : 1);
});
