#!/usr/bin/env node
// FORK-015: a tiny test app for audit-ux's self-test. Two variants: "bad" breaks
// the X-rules on purpose, "good" passes them. Every machine pass MUST flag bad
// and stay quiet on good (scripts/lib/self-test.mjs). No dependencies.
// usage: server.mjs --variant bad|good [--port 0] [--log <file>]  -> prints "READY <port>"
import { createServer } from 'node:http';
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listPage, formPage, detailPage, loginPage, messagePage } from './pages.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : dflt; };
const VARIANT = arg('variant', 'good');
const LOG = arg('log', '');
const BAD = VARIANT === 'bad';
const db = { clients: [], products: [], next: 1 };
const W = [9, 7, 3, 1, 9, 7, 3];

const log = (level, msg) => { if (LOG) appendFileSync(LOG, `${new Date().toISOString()} ${level} ${msg}\n`); };
const send = (res, status, body, type = 'text/html; charset=utf-8', extra = {}) => { res.writeHead(status, { 'content-type': type, ...extra }); res.end(body); };
const json = (res, status, obj) => send(res, status, JSON.stringify(obj), 'application/json');
const roleOf = (req) => (/(?:^|;\s*)role=(\w+)/.exec(req.headers.cookie ?? '') ?? [])[1] ?? null;

function readBody(req) {
  return new Promise((resolve) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch { resolve({}); } }); });
}

// Good accepts harmless variants (no hyphens, spaces) and canonicalises; bad wants the exact form.
function canonicalTax(v) {
  const raw = String(v ?? '').trim();
  const digits = BAD ? raw : raw.replace(/[\s-]/g, '');
  const m = BAD ? /^(\d{8})-([1-5])-(\d{2})$/.exec(digits) : /^(\d{8})([1-5])(\d{2})$/.exec(digits);
  if (!m || m[1] === '00000000') return null;
  const sum = W.reduce((a, w, i) => a + Number(m[1][i]) * w, 0);
  return Number(m[1][7]) === (10 - (sum % 10)) % 10 ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

function validateClient(body, entity) {
  const errors = [];
  const name = String(body.name ?? '').trim();
  if (!name) errors.push({ field: 'name', code: 'name_required', message: 'Add meg a nevet.' });
  if (name.length > 100) errors.push({ field: 'name', code: 'name_too_long', message: 'A név legfeljebb 100 karakter.' });
  if (entity === 'clients') {
    // X-ERR-6 (bad): no e-mail check, so a broken address saves.
    const email = String(body.email ?? '').trim();
    if (!BAD && email && !/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email)) errors.push({ field: 'email', code: 'email_invalid', message: 'Az e-mail cím formája: nev@pelda.hu.' });
    body.email = email;
    const tax = canonicalTax(body.tax);
    if (!tax) errors.push({ field: 'tax', code: 'tax_invalid', message: 'Az adószám formája: 12345678-1-12.' });
    else if (db.clients.some((c) => c.tax === tax)) return { conflict: { field: 'tax', code: 'tax_number_taken', message: 'Ezzel az adószámmal már van ügyfél.' } };
    body.tax = tax;
  }
  return { errors, name };
}

async function create(req, res, entity) {
  if (!roleOf(req)) return json(res, 401, { code: 'unauthenticated' });
  if (roleOf(req) !== 'owner') return BAD ? send(res, 403, '{"code":"forbidden"}', 'application/json') : json(res, 403, { code: 'forbidden', message: 'Nincs jogosultságod.' });
  const body = await readBody(req);
  const { errors, name, conflict } = validateClient(body, entity);
  // X-ONCE-1 (bad): a slow save, so a double click sends two requests before the first answers.
  if (BAD) await new Promise((ok) => { setTimeout(ok, 500); });
  if (conflict) return json(res, 409, { code: conflict.code, errors: [conflict] });
  // X-SPEED-3 (bad): a server error that only the log shows.
  if (BAD && name.length > 100) log('ERROR', `value too long for column "name" (${name.length} characters)`);
  if (errors.length) return json(res, 422, { code: 'validation', errors });
  const row = { id: db.next++, name, tax: body.tax ?? '', amount: Number(body.amount) || 0, email: body.email || null, status: 'active' };
  db[entity].push(row);
  log('INFO', `created ${entity} ${row.id}`);
  return json(res, 201, { id: row.id });
}

function seed(body) {
  const list = db[body.entity ?? 'clients'];
  const names = Array.isArray(body.values) && body.values.length ? body.values : null;
  const n = names ? names.length : Number(body.count) || 0;
  for (let i = 0; i < n; i += 1) {
    const id = db.next++;
    list.push({ id, name: names ? String(names[i]) : `Ügyfél ${String(i + 1).padStart(3, '0')}`, tax: '', amount: (i + 1) * 1000, email: i % 2 ? `c${id}@example.com` : null, status: body.status || 'active' });
  }
  return { seeded: n };
}

const sorted = (rows) => [...rows].sort((a, b) => new Intl.Collator('hu').compare(a.name, b.name));

function routePage(req, res, url) {
  const role = roleOf(req);
  if (url.pathname === '/login') return loginPage(res, send, url, BAD);
  if (!role) return BAD ? send(res, 401, 'Unauthorized') : send(res, 302, '', 'text/plain', { location: `/login?next=${encodeURIComponent(url.pathname)}` });
  if (url.pathname === '/' || url.pathname === '/clients') {
    const rows = !BAD && url.searchParams.get('sort') === 'name' ? sorted(db.clients) : db.clients;
    return send(res, 200, listPage({ rows, page: Number(url.searchParams.get('page')) || 1, sort: url.searchParams.get('sort'), role, bad: BAD }));
  }
  if (url.pathname === '/clients/new' || url.pathname === '/products/new') {
    const entity = url.pathname.split('/')[1];
    if (role !== 'owner' && !BAD) return send(res, 403, messagePage('Nincs hozzáférésed', 'Ehhez a művelethez tulajdonosi jog kell.'));
    return send(res, 200, formPage({ entity, bad: BAD && entity === 'clients' }));
  }
  const m = /^\/clients\/(\d+)$/.exec(url.pathname);
  if (m) {
    const row = db.clients.find((c) => c.id === Number(m[1]));
    if (!row) return BAD ? send(res, 500, "TypeError: Cannot read properties of undefined (reading 'name')", 'text/plain') : send(res, 404, messagePage('Nem található', 'Ez az ügyfél nem létezik.'));
    return send(res, 200, detailPage({ row, bad: BAD }));
  }
  if (url.pathname === '/broken') return send(res, 500, 'Internal Server Error', 'text/plain');
  return send(res, 404, messagePage('Nem található', 'Ez az oldal nem létezik.'));
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://local');
  if (url.pathname === '/client.js') return send(res, 200, readFileSync(join(HERE, 'client.js'), 'utf8'), 'text/javascript');
  if (req.method === 'POST' && url.pathname === '/__seed') return json(res, 200, seed(await readBody(req)));
  if (req.method === 'POST' && url.pathname === '/__reset') { const e = (await readBody(req)).entity ?? 'clients'; db[e] = []; return json(res, 200, { reset: e }); }
  if (url.pathname === '/__count') return json(res, 200, { count: db[url.searchParams.get('entity') ?? 'clients'].length });
  if (req.method === 'POST' && url.pathname === '/api/clients') return create(req, res, 'clients');
  if (req.method === 'POST' && url.pathname === '/api/products') return create(req, res, 'products');
  return routePage(req, res, url);
}

const server = createServer((req, res) => handle(req, res).catch((err) => send(res, 500, String(err.message), 'text/plain')));
server.listen(Number(arg('port', '0')), '127.0.0.1', () => { process.stdout.write(`READY ${server.address().port}\n`); });
