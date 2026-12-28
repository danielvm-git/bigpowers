#!/usr/bin/env node
// story: e48s15
// story: BUG-2026-07-18-setup-pyyaml-missing
// story: e39s04
// story: BUG-2026-11-03-atomic-yaml-writes
'use strict';
/*
 * srp-engine — reads every skills/<name>/SKILL.md, builds one record per skill, and hands the
 * records to the bash target adapters (scripts/adapters/*.sh), one bash process per adapter.
 * With --okf it also writes an OKF concept page per skill. Port of srp-engine.py,
 * srp_engine_okf.py and the link rewriting in srp_engine_links.py: a user needs Node only.
 *
 *   srp-engine.js --all [--okf]
 *   srp-engine.js <path-to-SKILL.md> [--dry-run] [--target <target>]
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { yaml } = require('./bp-yaml');
const { rewriteLinksForPi } = require('./link-utils');
const { pyStrip, pySplitlines, pyTitle, pyDumps, writeTextAtomic } = require('./py-compat');

/** A failure that stops the run: main() prints the message and exits with the code. */
class SrpError extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.exitCode = exitCode;
  }
}

// Core schema: no timestamps, so a bare date in front matter stays a string.
const loadYaml = (text) => yaml.load(text, { schema: yaml.CORE_SCHEMA });
const isDict = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Read a text file as Python's open(..., 'utf-8') does: \r\n and \r become \n. */
const readText = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');

function resolveRepoRoot() {
  const libDir = __dirname;
  const candidate = path.dirname(path.dirname(libDir)); // scripts/lib -> repo root
  const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
  if (isDir(path.join(candidate, 'scripts', 'lib')) || isDir(path.join(candidate, 'skills'))) return candidate;
  return path.dirname(libDir);
}

function parseSkill(skillMdPath) {
  if (!fs.existsSync(skillMdPath) || !fs.statSync(skillMdPath).isFile()) {
    throw new SrpError(`Error: file not found ${skillMdPath}`);
  }
  const skillDir = path.dirname(skillMdPath);
  const parts = readText(skillMdPath).split('---');
  if (parts.length < 3) throw new SrpError(`Error: invalid SKILL.md format in ${skillMdPath}`);

  const skillBody = parts.slice(2).join('---');
  let frontmatter;
  try {
    frontmatter = loadYaml(parts[1]);
  } catch (err) {
    throw new SrpError(`Error parsing YAML frontmatter in ${skillMdPath}: ${String(err.message).split('\n')[0]}`);
  }
  if (!isDict(frontmatter)) throw new SrpError(`Error: frontmatter is not a dictionary in ${skillMdPath}`);

  const get = (key, dflt) => (frontmatter[key] === undefined ? dflt : frontmatter[key]);
  let body = pyStrip(skillBody);

  // The other *.md files of the skill directory follow the body, sorted by name.
  const extras = fs.readdirSync(skillDir)
    .filter((f) => f.endsWith('.md') && !f.startsWith('.') && f !== 'SKILL.md')
    .filter((f) => fs.statSync(path.join(skillDir, f)).isFile())
    .sort();
  for (const f of extras) body += `\n\n---\n\n${pyStrip(readText(path.join(skillDir, f)))}`;

  body = pySplitlines(body).filter((line) => !line.includes('disable-model-invocation')).join('\n');

  return {
    name: get('name', ''),
    description: get('description', ''),
    effort: get('metadata', null)?.['bigpowers-effort'] ?? get('effort', 'standard'),
    model: get('model', ''),
    // Pi-native flag (FORK-003): kept out of the system prompt when true;
    // only the pi adapter renders it back into frontmatter.
    disableModelInvocation: get('disable-model-invocation', false) === true,
    body,
  };
}

function getActiveAdapters(repoRoot) {
  const fallback = ['cursor', 'gemini', 'pi'];
  const targetsFile = path.join(repoRoot, 'scripts', 'targets.yaml');
  if (!fs.existsSync(targetsFile)) return fallback;
  try {
    const data = loadYaml(fs.readFileSync(targetsFile, 'utf8'));
    const adapters = [];
    for (const target of data.targets || []) {
      const adapter = target.skill != null ? target.skill.adapter : undefined;
      if (adapter && !adapters.includes(adapter)) adapters.push(adapter);
    }
    return adapters.sort();
  } catch (err) {
    process.stderr.write(`Warning: error reading targets.yaml: ${err.message}\n`);
    return fallback;
  }
}

function iterateSkills(repoRoot) {
  let skillsRoot = path.join(repoRoot, 'skills');
  if (!fs.existsSync(skillsRoot) || !fs.statSync(skillsRoot).isDirectory()) skillsRoot = repoRoot;
  const skills = [];
  for (const entry of fs.readdirSync(skillsRoot)) {
    const skillMd = path.join(skillsRoot, entry, 'SKILL.md');
    if (fs.existsSync(skillMd) && fs.statSync(skillMd).isFile()) skills.push(skillMd);
  }
  return skills.sort();
}

/** First match of `cmd` on PATH (honours PATHEXT on Windows), or null. */
function which(cmd, env = process.env) {
  const exts = process.platform === 'win32' ? (env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : [''];
  for (const dir of (env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = path.join(dir, cmd + ext);
      try {
        if (fs.statSync(candidate).isFile()) { fs.accessSync(candidate, fs.constants.X_OK); return candidate; }
      } catch { /* not here */ }
    }
  }
  return null;
}

/**
 * An explicit bash path. On Windows, spawning the bare name 'bash' finds the WSL launcher stub in
 * System32 before Git Bash on PATH and aborts on hosts without a WSL distro. Ask PATH first.
 */
function resolveBash(env = process.env, whichFn = which) {
  return env.BIGPOWERS_BASH || whichFn('bash', env) || 'bash';
}

function dispatchToAdapter(skillData, target, repoRoot, { spawn = spawnSync, bash = resolveBash() } = {}) {
  const adapterPath = path.join(repoRoot, 'scripts', 'adapters', `${target}.sh`);
  if (!fs.existsSync(adapterPath)) throw new SrpError(`Error: adapter not found: ${adapterPath}`);
  const proc = spawn(bash, [adapterPath], { input: JSON.stringify(skillData), encoding: 'utf8' });
  if (proc.stdout) process.stdout.write(proc.stdout);
  if (proc.stderr) process.stderr.write(proc.stderr);
  if (proc.status !== 0) {
    throw new SrpError(`Error: adapter ${target} failed with exit code ${proc.status}`, proc.status || 1);
  }
}

/** One NUL-delimited stream for the whole run: name, description, model, body, pi body, disable-model-invocation per skill. */
function writeIrStream(records, { linkRewrite = rewriteLinksForPi } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bigpowers-ir-'));
  const streamPath = path.join(dir, 'ir.bin');
  const chunks = [];
  for (const data of records) {
    const piBody = linkRewrite(data.body, data.name);
    for (const field of [data.name, data.description, data.model, data.body, piBody, String(data.disableModelInvocation === true)]) {
      chunks.push(Buffer.from(String(field), 'utf8'), Buffer.from([0]));
    }
  }
  fs.writeFileSync(streamPath, Buffer.concat(chunks));
  return streamPath;
}

/**
 * Render every skill through each adapter with one bash process per adapter. One bash plus three
 * jq per skill and adapter (about 1,539 bash and 4,600 jq processes) exhausts process creation on
 * constrained Windows sessions, so the IR is written once and a small bash driver sources the adapter.
 */
function renderAll(records, adapters, repoRoot, deps = {}) {
  if (!records.length) return;
  const { spawn = spawnSync, write = writeIrStream, bash = resolveBash() } = deps;
  const driver = path.join(repoRoot, 'scripts', 'lib', 'adapter-render-all.sh');
  const streamPath = write(records);
  try {
    for (const adapter of adapters) {
      const adapterPath = path.join(repoRoot, 'scripts', 'adapters', `${adapter}.sh`);
      if (!fs.existsSync(adapterPath)) throw new SrpError(`Error: adapter not found: ${adapterPath}`);
      const env = { ...process.env };
      if (env.BP_REPO_ROOT === undefined) env.BP_REPO_ROOT = repoRoot;
      if (env.SKILLS_ROOT === undefined) env.SKILLS_ROOT = path.join(repoRoot, 'skills');
      const proc = spawn(bash, [driver, adapterPath, streamPath], { env, stdio: 'inherit' });
      if (proc.status !== 0) throw new SrpError(`Error: adapter ${adapter} failed with exit code ${proc.status}`);
    }
  } finally {
    try { fs.rmSync(path.dirname(streamPath), { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

const CRITICAL_PATH_SKILLS = new Set([
  'survey-context', 'elaborate-spec', 'model-domain', 'define-language',
  'design-interface', 'plan-work', 'plan-release', 'slice-tasks',
  'kickoff-branch', 'develop-tdd', 'audit-ux', 'audit-ui', 'verify-work', 'audit-code',
  'commit-message', 'release-branch', 'security-review',
  'assess-impact', 'investigate-bug', 'validate-fix', 'dispatch-agents',
  'request-review', 'respond-review', 'hook-commits', 'guard-git',
  'wire-observability', 'wire-ci', 'smoke-test', 'deploy', 'enforce-first',
]);

/** Write the OKF concept page for one skill (sync-skills.sh --okf). */
function renderOkfConcept(skillData, okfWikiSkills) {
  const { name, model, effort, description } = skillData;
  const phase = CRITICAL_PATH_SKILLS.has(name) ? 'critical-path' : 'utility';
  const title = pyTitle(name.replace(/-/g, ' '));
  const descEscaped = description.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

  const lines = ['---', 'okf_kind: concept', 'type: Skill', `id: ${name}`, `title: "${title}"`, `name: ${name}`, 'category: skills'];
  if (model) lines.push(`model: ${model}`);
  lines.push(`effort: ${effort}`, `phase: ${phase}`, `description: "${descEscaped}"`, 'references: []', '---', '', `# ${title}`, '', `**Phase:** ${phase}`);
  if (model) lines.push(`**Model:** ${model}`);
  lines.push(`**Effort:** ${effort}`, '', description, '', `> Auto-generated by sync-skills.sh --okf (e39s04) from skills/${name}/SKILL.md`);

  fs.mkdirSync(okfWikiSkills, { recursive: true });
  writeTextAtomic(path.join(okfWikiSkills, `${name}.md`), `${lines.join('\n')}\n`);
}

function main(argv) {
  const repoRoot = resolveRepoRoot();

  if (argv.includes('--all')) {
    const okfWiki = process.env.OKF_WIKI_SKILLS || path.join(repoRoot, 'specs', 'skills-wiki', 'skills');
    const records = iterateSkills(repoRoot).map(parseSkill).filter((r) => r.name);
    renderAll(records, getActiveAdapters(repoRoot), repoRoot);
    if (argv.includes('--okf')) for (const r of records) renderOkfConcept(r, okfWiki);
    return;
  }

  if (argv.length < 1) {
    throw new SrpError('Usage: srp-engine.js <path-to-SKILL.md> [--dry-run] [--target <target>]\n       srp-engine.js --all [--okf]');
  }

  let target = null;
  if (argv.includes('--target')) {
    target = argv[argv.indexOf('--target') + 1];
    if (target === undefined) throw new SrpError('Error: --target requires an argument');
  }

  let skillData = parseSkill(argv[0]);
  if (target === 'pi') skillData = { ...skillData, body_pi_skill: rewriteLinksForPi(skillData.body, skillData.name) };

  if (argv.includes('--dry-run') || !target) {
    process.stdout.write(`${pyDumps(skillData)}\n`);
    return;
  }
  dispatchToAdapter(skillData, target, repoRoot);
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    if (!(err instanceof SrpError)) throw err;
    process.stderr.write(`${err.message}\n`);
    process.exit(err.exitCode);
  }
}

module.exports = {
  SrpError, parseSkill, getActiveAdapters, iterateSkills, resolveBash, which, dispatchToAdapter,
  writeIrStream, renderAll, renderOkfConcept, rewriteLinksForPi,
};
