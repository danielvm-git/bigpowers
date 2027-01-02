#!/usr/bin/env node
// story: e60s01
// story: e61s02
// story: e64s02
// story: e76s02
// story: e69s02
// story: e74s02
// story: e71s02
// story: e62s02
// story: e73s02
// story: e70s02
// story: e67s02
// story: e66s02
// story: e72s02
// story: e68s02
// story: e65s02
// story: #134
// install-helpers.js — symlink helpers for bigpowers setup

const fs = require('fs');
const path = require('path');

// Package root — every link the installer creates points back into this
// directory, which is how "managed" is detected (see assertReplaceable).
const REPO_ROOT = path.resolve(__dirname, '..', '..');

// Windows denies symlink creation unless the shell is elevated or Developer
// Mode is on (EPERM). Directory *junctions* need no privilege, and Node reports
// a junction through lstat/readlink exactly like a symlink — so install,
// detectExistingInstall, and uninstall keep working. A file cannot be junctioned
// (the result is a broken reparse point), so a file link on Windows becomes a
// copy, tracked here so a reinstall replaces it and uninstall removes it.
const copiesPath = () => path.join(require('os').homedir(), '.bigpowers', 'managed-copies.json');

function managedCopies() {
  try {
    return new Set(JSON.parse(fs.readFileSync(copiesPath(), 'utf8')));
  } catch {
    return new Set();
  }
}

function saveCopies(copies) {
  fs.mkdirSync(path.dirname(copiesPath()), { recursive: true });
  fs.writeFileSync(copiesPath(), JSON.stringify([...copies], null, 2));
}

// Symlink on POSIX; on Windows junction directories and copy (tracked) files.
function createLink(src, dst) {
  if (process.platform !== 'win32') {
    fs.symlinkSync(src, dst);
    return;
  }
  if (!fs.existsSync(src)) return; // source absent from this build (e.g. AGENTS.md)
  if (fs.statSync(src).isDirectory()) {
    fs.symlinkSync(src, dst, 'junction');
    return;
  }
  try {
    fs.symlinkSync(src, dst);
    const copies = managedCopies();
    if (copies.delete(dst)) saveCopies(copies); // was a copy; now a real link
  } catch {
    fs.copyFileSync(src, dst);
    const copies = managedCopies();
    copies.add(dst);
    saveCopies(copies);
  }
}

// Refuse to replace a destination that is not already a bigpowers-managed
// symlink. Prevents setup from silently destroying a user's own file or
// directory (e.g. an existing ~/.claude/hooks/rtk-rewrite.sh installed by
// RTK itself, or a user-authored skills dir with a colliding name). (#112)
function assertReplaceable(dst) {
  let st;
  try {
    st = fs.lstatSync(dst);
  } catch {
    return; // nothing there — safe to create
  }
  if (st.isSymbolicLink()) {
    const target = fs.readlinkSync(dst);
    // Path-separator boundary: a string-prefix sibling of the package root
    // (e.g. <ROOT>-evil) is NOT managed by this package.
    if (target === REPO_ROOT || target.startsWith(REPO_ROOT + path.sep)) {
      return; // managed by bigpowers — safe to re-link
    }
    // A previous bigpowers install under another package manager or node
    // prefix (Homebrew, mise, a second nvm) points into a different
    // `node_modules/bigpowers` root. That is still bigpowers-managed — replace
    // it so `bigpowers update` self-heals from a stale sibling install instead
    // of refusing and telling the user to clean up by hand.
    if (target.includes(path.sep + 'node_modules' + path.sep + 'bigpowers')) {
      return;
    }
  }
  if (st.isFile() && managedCopies().has(dst)) {
    return; // file copy placed by the Windows fallback — safe to re-link
  }
  throw new Error(
    `Refusing to replace ${dst}: it exists and is not a bigpowers-managed symlink. ` +
    `Back it up or remove it manually, then re-run setup.`
  );
}

function linkSkills(skillsDir, targetDir) {
  for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (!fs.existsSync(path.join(skillsDir, entry.name, 'SKILL.md'))) continue;

    const src = path.join(skillsDir, entry.name);
    const dst = path.join(targetDir, entry.name);

    assertReplaceable(dst);
    fs.rmSync(dst, { force: true });
    createLink(src, dst);
  }
}

function linkDir(src, dst) {
  if (!fs.existsSync(src)) {
    throw new Error(
      `Link source missing: ${src} (run bash scripts/sync-skills.sh first)`
    );
  }
  assertReplaceable(dst);
  fs.rmSync(dst, { force: true });
  createLink(src, dst);
}

function linkFile(src, dst) {
  assertReplaceable(dst);
  fs.rmSync(dst, { force: true });
  createLink(src, dst);
}

function linkRenderedSkills(renderedDir, targetDir) {
  if (!fs.existsSync(renderedDir)) return;
  fs.mkdirSync(targetDir, { recursive: true });
  for (const entry of fs.readdirSync(renderedDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (!fs.existsSync(path.join(renderedDir, entry.name, 'SKILL.md'))) continue;
    linkDir(path.join(renderedDir, entry.name), path.join(targetDir, entry.name));
  }
}

function bridgeHermesConfig(configPath) {
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  if (fs.existsSync(configPath)) {
    const existing = fs.readFileSync(configPath, 'utf8');
    if (/^instructions:/m.test(existing)) return;
    fs.copyFileSync(configPath, configPath + '.bak');
    fs.appendFileSync(configPath, 'instructions: AGENTS.md\n');
    console.log(`install: appended instructions to ${configPath} (existing content preserved; backup at ${configPath}.bak)`);
    return;
  }
  fs.writeFileSync(configPath, 'instructions: AGENTS.md\n');
}

function linkHook(src, dst) {
  if (!fs.existsSync(src)) {
    throw new Error(
      `Hook source missing: ${src} (expected under repo skills/ or scripts/hooks/; fix path or restore file)`
    );
  }
  assertReplaceable(dst);
  fs.rmSync(dst, { force: true });
  createLink(src, dst);
  try { fs.chmodSync(src, 0o755); } catch {}
}

// ── Install per tool ─────────────────────────────────────────────────────────

function installGlobal(tool, repoRoot) {
  const homeDir = require('os').homedir();
  const skillsDir = path.join(repoRoot, 'skills');

  switch (tool.id) {
    case 'claude': {
      const targetDir = path.join(homeDir, '.claude', 'skills');
      fs.mkdirSync(targetDir, { recursive: true });
      linkSkills(skillsDir, targetDir);

      const hooksDir = path.join(homeDir, '.claude', 'hooks');
      fs.mkdirSync(hooksDir, { recursive: true });
      // The global git guard is no longer installed: agents run git freely.
      // Remove links left by older installs (guard-git stays an opt-in skill).
      removeSymlink(path.join(hooksDir, 'block-dangerous-git.sh'));
      removeSymlink(path.join(hooksDir, 'lib'));
      linkHook(
        path.join(repoRoot, 'scripts', 'hooks', 'rtk-rewrite.sh'),
        path.join(hooksDir, 'rtk-rewrite.sh')
      );
      break;
    }
    case 'gemini': {
      const extSrc = path.join(repoRoot, '.gemini', 'extensions', 'bigpowers');
      // Gemini CLI loads extensions from ~/.gemini/extensions. Antigravity owns
      // ~/.gemini/config/plugins/bigpowers, where Gemini used to install.
      const extDst = path.join(homeDir, '.gemini', 'extensions', 'bigpowers');
      removeLinkIfPointsTo(path.join(homeDir, '.gemini', 'config', 'plugins', 'bigpowers'), extSrc);
      fs.mkdirSync(path.dirname(extDst), { recursive: true });
      linkDir(extSrc, extDst);
      const hooksSrc = path.join(extSrc, 'hooks');
      const hooksDst = path.join(homeDir, '.gemini', 'hooks');
      fs.mkdirSync(hooksDst, { recursive: true });
      for (const hookFile of [
        'session-start',
        'run-hook.cmd',
        'before-tool-git-guard.sh',
        'before-tool-rtk.sh',
        'before-tool-token-mgmt.sh',
      ]) {
        linkHook(path.join(hooksSrc, hookFile), path.join(hooksDst, hookFile));
      }
      break;
    }
    case 'pi': {
      // e90s05: one channel per host — refuse while pi's package setting loads bigpowers.
      const other = require('./distribution-targets').otherChannel('pi', homeDir);
      if (other) throw new Error(other);
      const targetDir = path.join(homeDir, '.pi', 'agent', 'skills');
      fs.mkdirSync(targetDir, { recursive: true });
      linkSkills(skillsDir, targetDir);
      break;
    }
    case 'hermes': {
      const renderedDir = path.join(repoRoot, '.hermes', 'skills');
      const targetDir = path.join(homeDir, '.hermes', 'skills');
      linkRenderedSkills(renderedDir, targetDir);
      bridgeHermesConfig(path.join(homeDir, '.hermes', 'config.yaml'));
      const hookSrc = path.join(repoRoot, 'scripts', 'hooks', 'hermes', 'gateway', 'session-log');
      const hookDst = path.join(homeDir, '.hermes', 'hooks', 'session-log');
      if (fs.existsSync(hookSrc)) {
        fs.mkdirSync(path.dirname(hookDst), { recursive: true });
        linkDir(hookSrc, hookDst);
      }
      break;
    }
    case 'zcode': {
      const renderedDir = path.join(repoRoot, '.zcode', 'skills');
      const targetDir = path.join(homeDir, '.zcode', 'skills');
      linkRenderedSkills(renderedDir, targetDir);
      const agentsSrc = path.join(repoRoot, 'AGENTS.md');
      const agentsDst = path.join(homeDir, '.zcode', 'AGENTS.md');
      fs.mkdirSync(path.dirname(agentsDst), { recursive: true });
      linkFile(agentsSrc, agentsDst);
      break;
    }
    case 'mimo': {
      const renderedDir = path.join(repoRoot, '.mimocode', 'skills');
      const targetDir = path.join(homeDir, '.mimocode', 'skills');
      linkRenderedSkills(renderedDir, targetDir);
      const agentsSrc = path.join(repoRoot, 'AGENTS.md');
      const agentsDst = path.join(homeDir, '.mimocode', 'AGENTS.md');
      fs.mkdirSync(path.dirname(agentsDst), { recursive: true });
      linkFile(agentsSrc, agentsDst);
      break;
    }
    case 'vibe': {
      // story: e100s02
      const renderedDir = path.join(repoRoot, '.vibe', 'skills');
      const targetDir = path.join(homeDir, '.vibe', 'skills');
      linkRenderedSkills(renderedDir, targetDir);
      const agentsSrc = path.join(repoRoot, 'AGENTS.md');
      const agentsDst = path.join(homeDir, '.vibe', 'AGENTS.md');
      fs.mkdirSync(path.dirname(agentsDst), { recursive: true });
      linkFile(agentsSrc, agentsDst);
      break;
    }
    case 'antigravity':
    case 'agy': {
      // story: BUG-2026-11-26-agy-plugin-install
      const pluginSrc = path.join(repoRoot, '.bigpowers', 'rendered', 'antigravity');
      const pluginDst = path.join(homeDir, '.gemini', 'config', 'plugins', 'bigpowers');
      fs.mkdirSync(path.dirname(pluginDst), { recursive: true });
      linkDir(pluginSrc, pluginDst);
      // Clean up legacy per-skill symlinks from the old undiscoverable CLI path.
      removeManagedSkillLinks(path.join(homeDir, '.gemini', 'antigravity-cli', 'skills'), repoRoot);
      break;
    }
    case 'qwen':
      linkRenderedSkills(path.join(repoRoot, '.qwen/skills'), path.join(homeDir, '.qwen', 'skills'));
      {
        const agentsSrc = path.join(repoRoot, 'AGENTS.md');
        const agentsDst = path.join(homeDir, '.qwen', 'QWEN.md');
        fs.mkdirSync(path.dirname(agentsDst), { recursive: true });
        linkFile(agentsSrc, agentsDst);
      }
      {
        const hookSrc = path.join(repoRoot, 'scripts', 'hooks', 'qwen', 'pre-tool-git-guard.sh');
        const hookDst = path.join(homeDir, '.qwen', 'hooks', 'pre-tool-git-guard.sh');
        if (fs.existsSync(hookSrc)) {
          fs.mkdirSync(path.dirname(hookDst), { recursive: true });
          linkHook(hookSrc, hookDst);
        }
      }
      break; // story: e68s02
    case 'codebuddy':
      linkRenderedSkills(path.join(repoRoot, '.codebuddy/skills'), path.join(homeDir, '.codebuddy', 'skills'));
      {
        const agentsSrc = path.join(repoRoot, 'AGENTS.md');
        const agentsDst = path.join(homeDir, '.codebuddy', 'AGENTS.md');
        fs.mkdirSync(path.dirname(agentsDst), { recursive: true });
        linkFile(agentsSrc, agentsDst);
      }
      {
        const hookSrc = path.join(repoRoot, 'scripts', 'hooks', 'codebuddy', 'pre-tool-git-guard.sh');
        const hookDst = path.join(homeDir, '.codebuddy', 'hooks', 'pre-tool-git-guard.sh');
        if (fs.existsSync(hookSrc)) {
          fs.mkdirSync(path.dirname(hookDst), { recursive: true });
          linkHook(hookSrc, hookDst);
        }
      }
      break; // story: e72s02
    case 'cline':
      linkRenderedSkills(path.join(repoRoot, '.cline/skills'), path.join(homeDir, '.cline', 'skills'));
      break; // story: e66s02
    case 'kilo':
    case 'kilocode':
      {
        const renderedDir = path.join(repoRoot, '.kilocode/rules');
        const targetDir = path.join(homeDir, '.kilocode', 'rules');
        fs.mkdirSync(targetDir, { recursive: true });
        if (fs.existsSync(renderedDir)) {
          for (const f of fs.readdirSync(renderedDir)) {
            if (!f.endsWith('.md')) continue;
            linkFile(path.join(renderedDir, f), path.join(targetDir, f));
          }
        }
      }
      {
        const agentsSrc = path.join(repoRoot, 'AGENTS.md');
        const agentsDst = path.join(homeDir, '.kilocode', 'AGENTS.md');
        fs.mkdirSync(path.dirname(agentsDst), { recursive: true });
        if (fs.existsSync(agentsSrc)) fs.copyFileSync(agentsSrc, agentsDst);
      }
      break; // story: e67s02
    case 'trae':
      linkRenderedSkills(path.join(repoRoot, '.trae/skills'), path.join(homeDir, '.trae', 'skills'));
      {
        const agentsSrc = path.join(repoRoot, 'AGENTS.md');
        const agentsDst = path.join(homeDir, '.trae', 'AGENTS.md');
        fs.mkdirSync(path.dirname(agentsDst), { recursive: true });
        linkFile(agentsSrc, agentsDst);
      }
      {
        const hookSrc = path.join(repoRoot, 'scripts', 'hooks', 'trae', 'pre-tool-git-guard.sh');
        const hookDst = path.join(homeDir, '.trae', 'hooks', 'pre-tool-git-guard.sh');
        if (fs.existsSync(hookSrc)) {
          fs.mkdirSync(path.dirname(hookDst), { recursive: true });
          linkHook(hookSrc, hookDst);
        }
      }
      break; // story: e70s02
    case 'windsurf':
      {
        const renderedDir = path.join(repoRoot, '.windsurf/rules');
        const targetDir = path.join(homeDir, '.codeium/windsurf', 'rules');
        fs.mkdirSync(targetDir, { recursive: true });
        if (fs.existsSync(renderedDir)) {
          for (const f of fs.readdirSync(renderedDir)) {
            if (!f.endsWith('.md')) continue;
            linkFile(path.join(renderedDir, f), path.join(targetDir, f));
          }
        }
      }
      {
        const agentsSrc = path.join(repoRoot, 'AGENTS.md');
        const agentsDst = path.join(homeDir, '.codeium/windsurf', 'AGENTS.md');
        fs.mkdirSync(path.dirname(agentsDst), { recursive: true });
        if (fs.existsSync(agentsSrc)) fs.copyFileSync(agentsSrc, agentsDst);
      }
      {
        const hookSrc = path.join(repoRoot, 'scripts', 'hooks', 'windsurf', 'pre-tool-git-guard.sh');
        const hookDst = path.join(homeDir, '.codeium/windsurf', 'hooks', 'pre-tool-git-guard.sh');
        if (fs.existsSync(hookSrc)) {
          fs.mkdirSync(path.dirname(hookDst), { recursive: true });
          linkHook(hookSrc, hookDst);
        }
      }
      break; // story: e73s02
    case 'opencode':
      linkRenderedSkills(path.join(repoRoot, '.opencode/skills'), path.join(homeDir, '.config/opencode', 'skills'));
      {
        const agentsSrc = path.join(repoRoot, 'AGENTS.md');
        const agentsDst = path.join(homeDir, '.config/opencode', 'AGENTS.md');
        fs.mkdirSync(path.dirname(agentsDst), { recursive: true });
        linkFile(agentsSrc, agentsDst);
      }
      break; // story: e62s02
    case 'copilot':
      linkRenderedSkills(path.join(repoRoot, '.copilot/skills'), path.join(homeDir, '.copilot', 'skills'));
      {
        const agentsSrc = path.join(repoRoot, 'AGENTS.md');
        const agentsDst = path.join(homeDir, '.copilot', 'AGENTS.md');
        fs.mkdirSync(path.dirname(agentsDst), { recursive: true });
        if (fs.existsSync(agentsSrc)) fs.copyFileSync(agentsSrc, agentsDst);
      }
      break; // story: e71s02
    case 'cursor': {
      const rulesSrc = path.join(repoRoot, '.cursor', 'rules');
      const rulesDst = path.join(homeDir, '.cursor', 'rules');
      fs.mkdirSync(path.dirname(rulesDst), { recursive: true });
      linkDir(rulesSrc, rulesDst);
      break;
    }
    case 'codex': {
      const templatePath = path.join(repoRoot, 'templates', 'codex', 'AGENTS.md');
      const targetPath = path.join(homeDir, '.codex', 'AGENTS.md');
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      linkFile(templatePath, targetPath);
      break;
    }
  }
}

function installLocal(tool, repoRoot) {
  const skillsDir = path.join(repoRoot, 'skills');
  const cwd = process.cwd();

  switch (tool.id) {
    case 'claude': {
      const targetDir = path.join(cwd, '.claude', 'skills');
      fs.mkdirSync(targetDir, { recursive: true });
      linkSkills(skillsDir, targetDir);
      break;
    }
    case 'gemini': {
      const extSrc = path.join(repoRoot, '.gemini', 'extensions', 'bigpowers');
      const extDst = path.join(cwd, '.gemini', 'extensions', 'bigpowers');
      fs.mkdirSync(path.dirname(extDst), { recursive: true });
      linkDir(extSrc, extDst);
      break;
    }
    case 'pi': {
      const targetDir = path.join(cwd, '.pi', 'skills');
      fs.mkdirSync(targetDir, { recursive: true });
      linkSkills(skillsDir, targetDir);
      break;
    }
    case 'hermes': {
      const renderedDir = path.join(repoRoot, '.hermes', 'skills');
      const targetDir = path.join(cwd, '.hermes', 'skills');
      linkRenderedSkills(renderedDir, targetDir);
      bridgeHermesConfig(path.join(cwd, '.hermes', 'config.yaml'));
      break;
    }
    case 'zcode': {
      const renderedDir = path.join(repoRoot, '.zcode', 'skills');
      const targetDir = path.join(cwd, '.zcode', 'skills');
      linkRenderedSkills(renderedDir, targetDir);
      const agentsSrc = path.join(repoRoot, 'AGENTS.md');
      const agentsDst = path.join(cwd, '.zcode', 'AGENTS.md');
      fs.mkdirSync(path.dirname(agentsDst), { recursive: true });
      linkFile(agentsSrc, agentsDst);
      break;
    }
    case 'mimo': {
      const renderedDir = path.join(repoRoot, '.mimocode', 'skills');
      const targetDir = path.join(cwd, '.mimocode', 'skills');
      linkRenderedSkills(renderedDir, targetDir);
      const agentsSrc = path.join(repoRoot, 'AGENTS.md');
      const agentsDst = path.join(cwd, '.mimocode', 'AGENTS.md');
      fs.mkdirSync(path.dirname(agentsDst), { recursive: true });
      linkFile(agentsSrc, agentsDst);
      break;
    }
    case 'vibe': {
      // story: e100s02
      const renderedDir = path.join(repoRoot, '.vibe', 'skills');
      const targetDir = path.join(cwd, '.vibe', 'skills');
      linkRenderedSkills(renderedDir, targetDir);
      const agentsSrc = path.join(repoRoot, 'AGENTS.md');
      const agentsDst = path.join(cwd, '.vibe', 'AGENTS.md');
      fs.mkdirSync(path.dirname(agentsDst), { recursive: true });
      linkFile(agentsSrc, agentsDst);
      break;
    }
    case 'antigravity':
    case 'agy': {
      const renderedDir = path.join(repoRoot, '.bigpowers', 'rendered', 'antigravity', 'skills');
      const targetDir = path.join(cwd, '.agents', 'skills');
      linkRenderedSkills(renderedDir, targetDir);
      const agentsSrc = path.join(repoRoot, 'AGENTS.md');
      const agentsDst = path.join(cwd, 'AGENTS.md');
      if (!fs.existsSync(agentsDst)) {
        linkFile(agentsSrc, agentsDst);
      }
      break;
    }
    case 'cursor': {
      const rulesSrc = path.join(repoRoot, '.cursor', 'rules');
      const rulesDst = path.join(cwd, '.cursor', 'rules');
      fs.mkdirSync(path.dirname(rulesDst), { recursive: true });
      linkDir(rulesSrc, rulesDst);
      break;
    }
    case 'codex': {
      const templatePath = path.join(repoRoot, 'templates', 'codex', 'AGENTS.md');
      const targetPath = path.join(cwd, '.codex', 'AGENTS.md');
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      linkFile(templatePath, targetPath);
      break;
    }
  }
}

// ── Project provisioning (bigpowers init) ────────────────────────────────────

// Provision the CURRENT project (cwd) with the package's scripts/ tree and the
// specs/ scaffolding skill bodies assume. Package installs (pi, npm -g, npx)
// register skills but pi's package contract has no resource type for project
// files and no lifecycle script runs — so `bash scripts/*.sh` invocations and
// `→ verify:` gates in SKILL.md files fail outside a bigpowers checkout. (#116)
function initProject(repoRoot) {
  const cwd = process.cwd();
  if (path.resolve(cwd) === path.resolve(repoRoot)) {
    return { skipped: 'cwd-is-package' };
  }
  linkDir(path.join(repoRoot, 'scripts'), path.join(cwd, 'scripts'));
  const created = [];
  for (const rel of [path.join('specs', 'bugs'), path.join('specs', 'verifications')]) {
    const dir = path.join(cwd, rel);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      created.push(rel);
    }
  }
  return { skipped: null, scriptsLinked: true, created };
}

// Inverse of initProject: remove ONLY the managed scripts symlink and specs/
// scaffolding dirs we created (and only while untouched — user content survives).
function initProjectRemove(repoRoot) {
  const cwd = process.cwd();
  const scriptsLink = path.join(cwd, 'scripts');
  try {
    if (fs.lstatSync(scriptsLink).isSymbolicLink()
      && fs.readlinkSync(scriptsLink) === path.join(repoRoot, 'scripts')) {
      fs.unlinkSync(scriptsLink);
    }
  } catch {}
  for (const rel of [path.join('specs', 'bugs'), path.join('specs', 'verifications'), 'specs']) {
    const dir = path.join(cwd, rel);
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()
        && fs.readdirSync(dir).length === 0) {
        fs.rmdirSync(dir);
      }
    } catch {}
  }
}

// ── Uninstall per tool ───────────────────────────────────────────────────────

function uninstallTool(toolId, repoRoot) {
  const homeDir = require('os').homedir();
  // installLocal() resolves its own targets from process.cwd() at call time
  // (bin/setup.js never passes a mode/cwd into uninstallTool), so the
  // interactive Uninstall menu — which offers no global/local choice — must
  // clean whichever scope was actually installed into. Previously this
  // function only ever touched homeDir: a local install (`bigpowers install`
  // → Local) was reported as "removed" but every local symlink survived.
  const cwd = process.cwd();

  switch (toolId) {
    case 'claude': {
      removeRepoRootedSkillLinks(path.join(homeDir, '.claude', 'skills'), repoRoot);
      const hooksDir = path.join(homeDir, '.claude', 'hooks');
      removeSymlink(path.join(hooksDir, 'block-dangerous-git.sh'));
      removeSymlink(path.join(hooksDir, 'rtk-rewrite.sh'));
      removeSymlink(path.join(hooksDir, 'lib'));
      // installLocal('claude') only links skills/ (no hooks) into cwd/.claude/skills
      removeRepoRootedSkillLinks(path.join(cwd, '.claude', 'skills'), repoRoot);
      break;
    }
    case 'gemini':
      removeSymlink(path.join(homeDir, '.gemini', 'extensions', 'bigpowers'));
      // Legacy location, shared with Antigravity: remove only Gemini's own old link.
      removeLinkIfPointsTo(
        path.join(homeDir, '.gemini', 'config', 'plugins', 'bigpowers'),
        path.join(repoRoot, '.gemini', 'extensions', 'bigpowers')
      );
      for (const hookFile of [
        'session-start',
        'run-hook.cmd',
        'before-tool-git-guard.sh',
        'before-tool-rtk.sh',
        'before-tool-token-mgmt.sh',
      ]) {
        removeSymlink(path.join(homeDir, '.gemini', 'hooks', hookFile));
      }
      // installLocal('gemini') links repoRoot/.gemini/extensions/bigpowers into cwd
      removeSymlink(path.join(cwd, '.gemini', 'extensions', 'bigpowers'));
      break;
    case 'pi': {
      removeRepoRootedSkillLinks(path.join(homeDir, '.pi', 'agent', 'skills'), repoRoot);
      removeRepoRootedSkillLinks(path.join(cwd, '.pi', 'skills'), repoRoot);
      break;
    }
    case 'hermes': {
      const skillsDir = path.join(homeDir, '.hermes', 'skills');
      if (fs.existsSync(skillsDir)) {
        for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
          if (!entry.isSymbolicLink()) continue;
          const target = fs.readlinkSync(path.join(skillsDir, entry.name));
          if (target.startsWith(repoRoot) || target.includes('.hermes/skills')) {
            removeSymlink(path.join(skillsDir, entry.name));
          }
        }
      }
      removeSymlink(path.join(homeDir, '.hermes', 'hooks', 'session-log'));
      // installLocal('hermes') renders skills into cwd/.hermes/skills (no hook locally)
      const localSkillsDir = path.join(cwd, '.hermes', 'skills');
      if (fs.existsSync(localSkillsDir)) {
        for (const entry of fs.readdirSync(localSkillsDir, { withFileTypes: true })) {
          if (!entry.isSymbolicLink()) continue;
          const target = fs.readlinkSync(path.join(localSkillsDir, entry.name));
          if (target.startsWith(repoRoot) || target.includes('.hermes/skills')) {
            removeSymlink(path.join(localSkillsDir, entry.name));
          }
        }
      }
      break;
    }
    case 'zcode': {
      const skillsDir = path.join(homeDir, '.zcode', 'skills');
      if (fs.existsSync(skillsDir)) {
        for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
          if (!entry.isSymbolicLink()) continue;
          const target = fs.readlinkSync(path.join(skillsDir, entry.name));
          if (target.includes('bigpowers') || target.includes('.zcode/skills')) {
            removeSymlink(path.join(skillsDir, entry.name));
          }
        }
      }
      removeSymlink(path.join(homeDir, '.zcode', 'AGENTS.md'));
      removeManagedSkillLinks(path.join(cwd, '.zcode', 'skills'), repoRoot);
      removeSymlink(path.join(cwd, '.zcode', 'AGENTS.md'));
      break;
    }
    case 'mimo': {
      const skillsDir = path.join(homeDir, '.mimocode', 'skills');
      if (fs.existsSync(skillsDir)) {
        for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
          if (!entry.isSymbolicLink()) continue;
          const target = fs.readlinkSync(path.join(skillsDir, entry.name));
          if (target.includes('bigpowers') || target.includes('.mimocode/skills')) {
            removeSymlink(path.join(skillsDir, entry.name));
          }
        }
      }
      removeSymlink(path.join(homeDir, '.mimocode', 'AGENTS.md'));
      removeManagedSkillLinks(path.join(cwd, '.mimocode', 'skills'), repoRoot);
      removeSymlink(path.join(cwd, '.mimocode', 'AGENTS.md'));
      break;
    }
    case 'vibe': {
      // story: e100s02
      const skillsDir = path.join(homeDir, '.vibe', 'skills');
      if (fs.existsSync(skillsDir)) {
        for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
          if (!entry.isSymbolicLink()) continue;
          const target = fs.readlinkSync(path.join(skillsDir, entry.name));
          if (target.includes('bigpowers') || target.includes('.vibe/skills')) {
            removeSymlink(path.join(skillsDir, entry.name));
          }
        }
      }
      removeSymlink(path.join(homeDir, '.vibe', 'AGENTS.md'));
      removeManagedSkillLinks(path.join(cwd, '.vibe', 'skills'), repoRoot);
      removeSymlink(path.join(cwd, '.vibe', 'AGENTS.md'));
      break;
    }
    case 'antigravity':
    case 'agy': {
      removeSymlink(path.join(homeDir, '.gemini', 'config', 'plugins', 'bigpowers'));
      const skillsDir = path.join(homeDir, '.gemini', 'antigravity-cli', 'skills');
      if (fs.existsSync(skillsDir)) {
        for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
          if (!entry.isSymbolicLink()) continue;
          const target = fs.readlinkSync(path.join(skillsDir, entry.name));
          if (target.includes('bigpowers') || target.includes('.agents/skills')) {
            removeSymlink(path.join(skillsDir, entry.name));
          }
        }
      }
      // installLocal('antigravity') links the render output
      // (.bigpowers/rendered/antigravity/skills) into cwd/.agents/skills — the
      // Antigravity workspace discovery path — and, only if absent, symlinks
      // cwd/AGENTS.md. Skip the local skills dir entirely when cwd === repoRoot:
      // that is this repo's own workspace (the installer's INPUT), not an
      // install target, and must never be touched by uninstall (#209).
      if (cwd !== repoRoot) {
        removeManagedSkillLinks(path.join(cwd, '.agents', 'skills'), repoRoot);
      }
      removeSymlink(path.join(cwd, 'AGENTS.md'));
      break;
    }
    case 'cursor':
      removeSymlink(path.join(homeDir, '.cursor', 'rules'));
      removeSymlink(path.join(cwd, '.cursor', 'rules'));
      break;
    case 'codex':
      {
        const skillsDir = path.join(homeDir, '.codex', 'skills');
        if (fs.existsSync(skillsDir)) {
          for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
            if (!entry.isSymbolicLink()) continue;
            removeSymlink(path.join(skillsDir, entry.name));
          }
        }
      }
      removeSymlink(path.join(homeDir, '.codex', 'hooks', 'pre-tool-git-guard.sh'));
      removeSymlink(path.join(homeDir, '.codex', 'AGENTS.md'));
      // installLocal('codex') only symlinks cwd/.codex/AGENTS.md (no skills/hooks locally)
      removeSymlink(path.join(cwd, '.codex', 'AGENTS.md'));
      break; // story: e65s02
    case 'qwen':
      removeManagedSkillLinks(path.join(homeDir, '.qwen', 'skills'), repoRoot);
      removeSymlink(path.join(homeDir, '.qwen', 'QWEN.md'));
      removeSymlink(path.join(homeDir, '.qwen', 'hooks', 'pre-tool-git-guard.sh'));
      break; // story: e68s02
    case 'codebuddy':
      removeManagedSkillLinks(path.join(homeDir, '.codebuddy', 'skills'), repoRoot);
      removeSymlink(path.join(homeDir, '.codebuddy', 'AGENTS.md'));
      removeSymlink(path.join(homeDir, '.codebuddy', 'hooks', 'pre-tool-git-guard.sh'));
      break; // story: e72s02
    case 'cline':
      removeManagedSkillLinks(path.join(homeDir, '.cline', 'skills'), repoRoot);
      break; // story: e66s02
    case 'kilo':
    case 'kilocode': {
      const rulesDir = path.join(homeDir, '.kilocode', 'rules');
      if (fs.existsSync(rulesDir)) {
        for (const f of fs.readdirSync(rulesDir)) {
          if (!f.endsWith('.md')) continue;
          removeSymlink(path.join(rulesDir, f));
        }
      }
      removeManagedFile(path.join(homeDir, '.kilocode', 'AGENTS.md'));
      break; // story: e67s02
    }
    case 'trae':
      removeManagedSkillLinks(path.join(homeDir, '.trae', 'skills'), repoRoot);
      removeSymlink(path.join(homeDir, '.trae', 'AGENTS.md'));
      removeSymlink(path.join(homeDir, '.trae', 'hooks', 'pre-tool-git-guard.sh'));
      break; // story: e70s02
    case 'windsurf': {
      const rulesDir = path.join(homeDir, '.codeium', 'windsurf', 'rules');
      if (fs.existsSync(rulesDir)) {
        for (const f of fs.readdirSync(rulesDir)) {
          if (!f.endsWith('.md')) continue;
          removeSymlink(path.join(rulesDir, f));
        }
      }
      removeManagedFile(path.join(homeDir, '.codeium', 'windsurf', 'AGENTS.md'));
      removeSymlink(path.join(homeDir, '.codeium', 'windsurf', 'hooks', 'pre-tool-git-guard.sh'));
      break; // story: e73s02
    }
    case 'opencode':
      removeManagedSkillLinks(path.join(homeDir, '.config', 'opencode', 'skills'), repoRoot);
      removeSymlink(path.join(homeDir, '.config', 'opencode', 'AGENTS.md'));
      break; // story: e62s02
    case 'copilot':
      removeManagedSkillLinks(path.join(homeDir, '.copilot', 'skills'), repoRoot);
      removeManagedFile(path.join(homeDir, '.copilot', 'AGENTS.md'));
      break; // story: e71s02
  }
}

// Remove p only when it is a symlink that points exactly at target. Used to migrate a
// link an older installer left at a path another host now owns, without touching that
// host's own link or a user-owned entry (BUG-2026-12-20-gemini-agy-install-path-clash).
function removeLinkIfPointsTo(p, target) {
  try {
    if (fs.lstatSync(p).isSymbolicLink() && fs.readlinkSync(p) === target) {
      fs.unlinkSync(p);
      return true;
    }
  } catch (_) { /* absent: nothing to migrate */ }
  return false;
}

function removeSymlink(p) {
  try {
    const stat = fs.lstatSync(p);
    if (stat.isSymbolicLink()) {
      fs.unlinkSync(p);
      return true;
    }
    const copies = managedCopies();
    if (stat.isFile() && copies.has(p)) {
      fs.unlinkSync(p);
      copies.delete(p);
      saveCopies(copies);
      return true;
    }
  } catch {}
  return false;
}

// Strict variant of removeManagedSkillLinks: only removes symlinks whose
// target starts with THIS repoRoot exactly (no 'bigpowers' substring match).
// Used for claude/pi, where a looser match could delete symlinks pointing at
// an unrelated bigpowers checkout elsewhere on disk (e.g. a second clone).
function removeRepoRootedSkillLinks(skillsDir, repoRoot) {
  if (!fs.existsSync(skillsDir)) return;
  for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
    if (!entry.isSymbolicLink()) continue;
    const linkPath = path.join(skillsDir, entry.name);
    let target;
    try {
      target = fs.readlinkSync(linkPath);
    } catch {
      continue;
    }
    if (target.startsWith(repoRoot)) {
      removeSymlink(linkPath);
    }
  }
}

// Remove bigpowers-managed skill symlinks from a tool's skills dir. Only touches
// symlinks that resolve back into the repo (installGlobal creates them via
// linkRenderedSkills → linkDir), leaving any user-authored entries alone.
function removeManagedSkillLinks(skillsDir, repoRoot) {
  if (!fs.existsSync(skillsDir)) return;
  for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
    if (!entry.isSymbolicLink()) continue;
    const linkPath = path.join(skillsDir, entry.name);
    let target;
    try {
      target = fs.readlinkSync(linkPath);
    } catch {
      continue;
    }
    if (target.startsWith(repoRoot) || target.includes('bigpowers')) {
      removeSymlink(linkPath);
    }
  }
}

// Remove a file the installer placed as a plain copy (kilo/windsurf/copilot use
// fs.copyFileSync for AGENTS.md, so removeSymlink would skip it). Also handles
// the symlink case so it's safe on either install shape.
function removeManagedFile(p) {
  try {
    const stat = fs.lstatSync(p);
    if (stat.isSymbolicLink() || stat.isFile()) {
      fs.unlinkSync(p);
      return true;
    }
  } catch {}
  return false;
}

function detectExistingInstall() {
  const homeDir = require('os').homedir();
  const marker = path.join(homeDir, '.claude', 'skills', 'survey-context');
  try {
    const stat = fs.lstatSync(marker);
    return stat.isSymbolicLink();
  } catch {
    return false;
  }
}

module.exports = {
  linkSkills,
  linkDir,
  linkFile,
  linkHook,
  installGlobal,
  installLocal,
  initProject,
  initProjectRemove,
  uninstallTool,
  removeSymlink,
  detectExistingInstall,
};
