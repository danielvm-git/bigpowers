// story: e96s03
// Local OTLP/HTTP receiver and report for Claude Code cost and token events.
// Only the fields listed in FIELDS are written: no prompt, file content or account data.
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');

const EVENT = 'api_request';
const FIELDS = ['model', 'skill.name', 'cost_usd', 'input_tokens', 'output_tokens',
  'cache_read_tokens', 'cache_creation_tokens', 'request_id'];
const NUMBERS = ['cost_usd', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_creation_tokens'];
const NOT_MEASURED = 'not measured';
const MAX_BODY = 16 * 1024 * 1024;

const value = (v = {}) => v.stringValue ?? v.intValue ?? v.doubleValue ?? v.boolValue;
const attributes = (list = []) => Object.fromEntries(list.map((a) => [a.key, value(a.value)]));

function storyNow() {
  try {
    const script = path.join(__dirname, '..', 'add-story-trailer.sh');
    return execFileSync('bash', [script, '--story'], { encoding: 'utf8' }).trim() || null;
  } catch {
    return null;
  }
}

function toRow(attrs, story, time) {
  const row = { at: time, story };
  for (const key of FIELDS) {
    const name = key === 'skill.name' ? 'skill' : key;
    const raw = attrs[key];
    row[name] = raw === undefined ? null : NUMBERS.includes(key) ? Number(raw) : String(raw);
  }
  return row;
}

/** Rows of every api_request event in one OTLP logs export (JSON encoding). */
function parseExport(body, activeStory) {
  const rows = [];
  for (const resource of body.resourceLogs || []) {
    const shared = attributes(resource.resource && resource.resource.attributes);
    for (const scope of resource.scopeLogs || []) {
      for (const record of scope.logRecords || []) {
        const attrs = { ...shared, ...attributes(record.attributes) };
        if (attrs['event.name'] !== EVENT) continue;
        const story = attrs.story ? String(attrs.story) : activeStory();
        rows.push(toRow(attrs, story, attrs['event.timestamp'] || null));
      }
    }
  }
  return rows;
}

function readRows(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

/** Appends the rows not already stored; an exporter may resend a batch. */
function store(file, rows) {
  const seen = new Set(readRows(file).map((r) => r.request_id).filter(Boolean));
  const fresh = rows.filter((r) => !r.request_id || !seen.has(r.request_id));
  if (fresh.length === 0) return 0;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, fresh.map((r) => `${JSON.stringify(r)}\n`).join(''));
  return fresh.length;
}

function total(rows, key) {
  const known = rows.map((r) => r[key]).filter(Number.isFinite);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
}

function line(label, rows) {
  const show = (n, digits) => (n === null ? NOT_MEASURED : digits ? n.toFixed(digits) : String(n));
  const cells = [show(total(rows, 'cost_usd'), 4),
    ...NUMBERS.slice(1).map((key) => show(total(rows, key)))];
  return [label, ...cells].join('\t');
}

function section(title, rows, key) {
  const groups = new Map();
  for (const row of rows) {
    const name = row[key] || `(no ${key})`;
    groups.set(name, [...(groups.get(name) || []), row]);
  }
  const header = [title, 'cost_usd', 'input', 'output', 'cache_read', 'cache_creation'].join('\t');
  return [header, ...[...groups].sort().map(([name, own]) => line(name, own))].join('\n');
}

function report(rows, story) {
  const own = story ? rows.filter((r) => r.story === story) : rows;
  if (own.length === 0) return `${story || 'usage'}: ${NOT_MEASURED}`;
  return `${section('story', own, 'story')}\n\n${section('skill', own, 'skill')}`;
}

function serve(file, port) {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > MAX_BODY) req.destroy();
    });
    req.on('end', () => {
      try {
        if (req.method === 'POST' && req.url === '/v1/logs') store(file, parseExport(JSON.parse(body), storyNow));
        res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
      } catch (err) {
        console.error(`collect-usage: bad export: ${err.message}`);
        res.writeHead(400).end();
      }
    });
  });
  // Loopback only: nothing leaves the machine.
  server.listen(port, '127.0.0.1', () => console.log(`collect-usage: listening on 127.0.0.1:${server.address().port}`));
}

function main([command, ...rest]) {
  const opts = {};
  for (let i = 0; i < rest.length; i += 2) opts[rest[i]] = rest[i + 1];
  const file = opts['--file'] || 'specs/metrics/usage.local.jsonl';
  if (command === 'serve') return serve(file, Number(opts['--port'] ?? 4318));
  if (command === 'ingest') {
    const body = JSON.parse(fs.readFileSync(opts['--export'], 'utf8'));
    return console.log(`collect-usage: stored ${store(file, parseExport(body, storyNow))} request(s)`);
  }
  if (command === 'report') return console.log(report(readRows(file), opts['--story']));
  throw new Error(`unknown command '${command}'`);
}

try {
  main(process.argv.slice(2));
} catch (err) {
  console.error(`collect-usage: ${err.message}`);
  process.exit(1);
}
