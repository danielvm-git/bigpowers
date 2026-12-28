#!/usr/bin/env node
// FORK-015: seed, reset and count for the audit-ux test app. It shows the shape a
// repo's own seeder MUST offer: `seed <entity> --count N [--values file] [--status S]`.
// Empty flag values count as absent, so plan templates can leave a placeholder blank.
import { readFileSync } from 'node:fs';

const [cmd, ...rest] = process.argv.slice(2);
const opt = (name) => { const i = rest.indexOf(`--${name}`); const v = i >= 0 ? rest[i + 1] : ''; return v && !v.startsWith('--') ? v : ''; };
const base = opt('base') || 'http://127.0.0.1:4100';
const entity = opt('entity') || 'clients';

async function post(path, body) {
  const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  return res.json();
}

async function main() {
  if (cmd === 'reset') return post('/__reset', { entity });
  if (cmd === 'count') return (await fetch(`${base}/__count?entity=${entity}`)).json();
  if (cmd === 'seed') {
    const values = opt('values') ? JSON.parse(readFileSync(opt('values'), 'utf8')) : undefined;
    return post('/__seed', { entity, count: Number(opt('count')) || 0, values, status: opt('status') || undefined });
  }
  throw new Error(`unknown command '${cmd}'; use seed, reset or count`);
}

main().then((out) => process.stdout.write(`${JSON.stringify(out)}\n`)).catch((err) => { process.stderr.write(`ctl: ${err.message}\n`); process.exit(1); });
