#!/usr/bin/env bash
# story: e89s06
# check-host-mcp.sh [--root DIR] — the shipped MCP config must start the way hosts spawn it.
# Static, offline checks on the installed tree: .mcp.json shape (no VS Code-only placeholders,
# env references carry a default, no keys hosts report as "Ignored settings"), the server entry
# exists, and every bare import in the built server is a declared root dependency (#123: the
# published tarball had no bigpowers-mcp/node_modules). Issue #213. The spawn itself is
# exercised by scripts/mcp-smoke.ts, which run-host-conformance.sh calls.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROOT="$REPO_ROOT"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --root) ROOT="$(cd "${2:?--root needs a directory}" && pwd)"; shift 2 ;;
    *) echo "check-host-mcp: unknown argument: $1" >&2; exit 2 ;;
  esac
done

CHECK_ROOT="$ROOT" node - <<'NODE'
const fs = require('fs'), path = require('path');
const root = process.env.CHECK_ROOT;
const problems = [];
const bad = (m) => problems.push(m);

const mcpPath = path.join(root, '.mcp.json');
let cfg;
try { cfg = JSON.parse(fs.readFileSync(mcpPath, 'utf8')); } catch (e) { bad(`.mcp.json unreadable: ${e.message}`); }

const SERVER_KEYS = new Set(['command', 'args', 'cwd', 'env', 'type', 'url', 'headers', 'disabled']);
// POSIX ${VAR:-default} with nothing set in the environment, as a host that does not inject it.
const expand = (v) => v.replace(/\$\{([^}:]+)(?::-([^}]*))?\}/g, (w, _n, d) => (d === undefined ? w : d));

for (const [name, s] of Object.entries((cfg && cfg.mcpServers) || {})) {
  for (const k of Object.keys(s)) if (!SERVER_KEYS.has(k)) bad(`${name}: key "${k}" is ignored by hosts ("Ignored settings")`);
  const strings = [s.command, s.cwd, ...(s.args || []), ...Object.values(s.env || {})].filter((x) => typeof x === 'string');
  for (const v of strings) {
    if (/workspaceFolder/.test(v)) bad(`${name}: "${v}" uses workspaceFolder, a VS Code token no host expands (#123)`);
    for (const m of v.matchAll(/\$\{([^}:]+)(:-[^}]*)?\}/g)) {
      if (!m[2]) bad(`${name}: "\${${m[1]}}" has no :- default; hosts that do not set it spawn a literal path (#168)`);
    }
  }
  const entry = (s.args || []).map((a) => expand(String(a))).find((a) => /\.[cm]?js$/.test(a));
  if (entry) {
    const file = path.resolve(root, entry);
    if (!fs.existsSync(file)) bad(`${name}: server entry ${path.relative(root, file)} does not exist`);
  }
}

// Runtime closure: bare imports of the built server must be root dependencies.
const buildDir = path.join(root, 'bigpowers-mcp', 'build');
const builtin = new Set(require('module').builtinModules.flatMap((m) => [m, `node:${m}`]));
let deps = {};
try { deps = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies || {}; } catch { bad('package.json unreadable'); }
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(d, e.name)) : /\.[cm]?js$/.test(e.name) ? [path.join(d, e.name)] : []) : []);
const needed = new Map();
for (const f of walk(buildDir)) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm)) {
    const spec = m[1];
    if (spec.startsWith('.') || spec.startsWith('/') || builtin.has(spec) || spec.startsWith('node:')) continue;
    const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
    if (!needed.has(pkg)) needed.set(pkg, path.relative(root, f));
  }
}
for (const [pkg, from] of needed) if (!deps[pkg]) bad(`${from} imports ${pkg}, which is not in the root dependencies (#123)`);

if (problems.length) {
  console.error(`check-host-mcp: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`check-host-mcp: OK (${Object.keys((cfg && cfg.mcpServers) || {}).length} server, ${needed.size} runtime imports declared)`);
NODE
