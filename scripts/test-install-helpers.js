#!/usr/bin/env node
// story: e60s01
// story: #134
// Regression selftest for scripts/lib/install-helpers.js (Wave 0 closeout).
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { mkdtempSync, rmSync } = fs;

const ROOT = path.resolve(__dirname, '..');
const tmpHome = mkdtempSync(path.join(os.tmpdir(), 'bp-install-helpers-'));
process.env.HOME = tmpHome;
process.env.USERPROFILE = tmpHome; // os.homedir() prefers USERPROFILE on Windows

const { installGlobal, linkHook } = require('../scripts/lib/install-helpers.js');

const isWindows = process.platform === 'win32';

// Directories become junctions on Windows, which lstat reports as symlinks.
// Files cannot be symlinked without Developer Mode, so createLink copies them;
// accept either shape and prove a copy matches the source byte-for-byte.
function assertLinkedFile(dst, src, msg) {
  const st = fs.lstatSync(dst);
  if (st.isSymbolicLink()) {
    assert.strictEqual(fs.readlinkSync(dst), src, msg);
    return;
  }
  assert.ok(isWindows && st.isFile(), `${msg} (expected a symlink, or a Windows copy)`);
  assert.strictEqual(fs.readFileSync(dst, 'utf8'), fs.readFileSync(src, 'utf8'), msg);
}

try {
  const hookSrc = path.join(ROOT, 'skills', 'guard-git', 'scripts', 'block-dangerous-git.sh');
  assert.ok(fs.existsSync(hookSrc), `Claude guard-git hook source must exist: ${hookSrc}`);

  const rtkSrc = path.join(ROOT, 'scripts', 'hooks', 'rtk-rewrite.sh');
  assert.ok(fs.existsSync(rtkSrc), `rtk-rewrite hook source must exist: ${rtkSrc}`);

  assert.throws(
    () => linkHook(path.join(tmpHome, 'missing-hook.sh'), path.join(tmpHome, 'dst-hook.sh')),
    /Hook source missing/
  );

  const { linkDir, uninstallTool } = require('../scripts/lib/install-helpers.js');
  assert.throws(
    () => linkDir(path.join(tmpHome, 'missing-dir'), path.join(tmpHome, 'dst-dir')),
    /Link source missing/
  );

  const setupSrc = fs.readFileSync(path.join(ROOT, 'bin/setup.js'), 'utf8');
  const catalogue = require(path.join(ROOT, 'scripts', 'lib', 'setup-catalogue')).setupCatalogue(ROOT);
  assert.ok(catalogue.TOOLS.some((t) => t.id === 'pi') && catalogue.SUPPORTED_IDS.has('pi'),
    'setup catalogue must list and support pi');
  assert.ok(!/const ALL_ID/.test(setupSrc), 'dead ALL_ID constant must be removed');

  // The global Claude git guard (block-dangerous-git.sh + lib/) is no longer
  // installed: agents may run git freely. A stale link from an older install
  // must be cleaned up by the next install.
  const linked = path.join(tmpHome, '.claude', 'hooks', 'block-dangerous-git.sh');
  const libLinked = path.join(tmpHome, '.claude', 'hooks', 'lib');
  fs.mkdirSync(path.dirname(linked), { recursive: true });
  fs.symlinkSync(hookSrc, linked);
  fs.symlinkSync(path.join(ROOT, 'skills', 'guard-git', 'scripts', 'lib'), libLinked);

  installGlobal({ id: 'claude', name: 'Claude Code' }, ROOT);

  assert.ok(!fs.existsSync(linked), 'install must not link (and must remove stale) block-dangerous-git.sh');
  assert.ok(!fs.existsSync(libLinked), 'install must not link (and must remove stale) guard-git lib/');

  const rtkLinked = path.join(tmpHome, '.claude', 'hooks', 'rtk-rewrite.sh');
  assertLinkedFile(rtkLinked, rtkSrc, 'rtk-rewrite.sh must link to scripts/hooks source');

  if (isWindows) {
    // Windows EPERM regression: without Developer Mode the hooks above are
    // copies. A reinstall must not trip the "Refusing to replace" guard, and
    // uninstall must remove the copies and clear them from the manifest.
    const manifest = path.join(tmpHome, '.bigpowers', 'managed-copies.json');
    const tracked = () => (fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest, 'utf8')) : []);
    for (const p of [rtkLinked]) {
      if (!fs.lstatSync(p).isSymbolicLink()) {
        assert.ok(tracked().includes(p), `Windows copy must be tracked in the manifest: ${p}`);
      }
    }
    installGlobal({ id: 'claude', name: 'Claude Code' }, ROOT); // idempotent reinstall
    uninstallTool('claude', ROOT);
    assert.ok(!fs.existsSync(rtkLinked), 'uninstall must remove the rtk-rewrite hook');
    assert.deepStrictEqual(
      tracked().filter((p) => p === rtkLinked),
      [],
      'uninstall must clear removed copies from the manifest'
    );
  }

  installGlobal({ id: 'pi', name: 'pi' }, ROOT);
  const piSkill = path.join(tmpHome, '.pi', 'agent', 'skills');
  assert.ok(fs.existsSync(piSkill), 'pi skills dir must exist after installGlobal');
  const sample = fs.readdirSync(piSkill).find((n) => {
    try {
      return fs.lstatSync(path.join(piSkill, n)).isSymbolicLink();
    } catch {
      return false;
    }
  });
  assert.ok(sample, 'pi install must create at least one skill symlink');
  assert.ok(
    fs.readlinkSync(path.join(piSkill, sample)).includes(path.join('skills', sample)),
    'pi skill symlink must point into repo skills/'
  );

  uninstallTool('pi', ROOT);
  assert.ok(
    !fs.existsSync(path.join(piSkill, sample)),
    'uninstallTool(pi) must remove repo-rooted skill symlinks'
  );

  // A previous bigpowers install under a different package manager or node
  // prefix (Homebrew, mise, a second nvm) leaves links into a sibling
  // node_modules/bigpowers root. assertReplaceable must treat those as managed
  // and replace them, not refuse and strand the user on 'Refusing to replace'.
  {
    const siblingRoot = path.join(tmpHome, 'homebrew', 'lib', 'node_modules', 'bigpowers');
    const siblingSkill = path.join(siblingRoot, 'skills', 'audit-code');
    fs.mkdirSync(siblingSkill, { recursive: true });
    fs.writeFileSync(path.join(siblingSkill, 'SKILL.md'), '---\nname: audit-code\ndescription: x\n---\n');
    const claudeSkills = path.join(tmpHome, '.claude', 'skills');
    fs.mkdirSync(claudeSkills, { recursive: true });
    const staleLink = path.join(claudeSkills, 'audit-code');
    // The claude install above already linked audit-code; replace it with a
    // stale sibling link to prove the reinstall self-heals.
    fs.rmSync(staleLink, { force: true });
    fs.symlinkSync(siblingSkill, staleLink);

    assert.doesNotThrow(
      () => installGlobal({ id: 'claude', name: 'Claude Code' }, ROOT),
      'a sibling bigpowers install must be replaceable, not refused'
    );
    assert.ok(
      fs.readlinkSync(staleLink).includes(path.join('skills', 'audit-code')),
      'the stale sibling link must be re-pointed at this repo\'s skills/'
    );
    assert.ok(
      !fs.readlinkSync(staleLink).includes('homebrew'),
      'the stale sibling link must no longer point into the sibling root'
    );
  }

  const rulesSrc = path.join(ROOT, '.cursor', 'rules');
  assert.ok(fs.existsSync(rulesSrc), '.cursor/rules must exist (run sync-skills)');
  installGlobal({ id: 'cursor', name: 'Cursor' }, ROOT);
  const rulesDst = path.join(tmpHome, '.cursor', 'rules');
  assert.ok(fs.lstatSync(rulesDst).isSymbolicLink(), 'cursor rules must be symlinked');
  assert.strictEqual(fs.readlinkSync(rulesDst), rulesSrc, 'cursor rules symlink must point at repo .cursor/rules');
  uninstallTool('cursor', ROOT);
  assert.ok(!fs.existsSync(rulesDst), 'uninstallTool(cursor) must remove rules symlink');

  // Regression: every tool the uninstall menu offers must have a real uninstall
  // path. Before this, qwen/codebuddy/cline/kilo/trae/windsurf/opencode/copilot
  // had install cases but no uninstall case — uninstall reported success while
  // leaving every symlink in place.
  installGlobal({ id: 'qwen', name: 'Qwen Code' }, ROOT);
  const qwenSkills = path.join(tmpHome, '.qwen', 'skills');
  const qwenSample = fs.existsSync(qwenSkills)
    && fs.readdirSync(qwenSkills).find((n) => {
      try { return fs.lstatSync(path.join(qwenSkills, n)).isSymbolicLink(); } catch { return false; }
    });
  assert.ok(qwenSample, 'qwen install must create at least one skill symlink');
  uninstallTool('qwen', ROOT);
  assert.ok(
    !fs.existsSync(path.join(qwenSkills, qwenSample)),
    'uninstallTool(qwen) must remove repo-rooted skill symlinks'
  );

  // copilot writes AGENTS.md as a plain copy (not a symlink); uninstall must
  // still remove it via removeManagedFile.
  installGlobal({ id: 'copilot', name: 'Copilot' }, ROOT);
  const copilotAgents = path.join(tmpHome, '.copilot', 'AGENTS.md');
  const copilotHadAgents = fs.existsSync(copilotAgents);
  uninstallTool('copilot', ROOT);
  if (copilotHadAgents) {
    assert.ok(!fs.existsSync(copilotAgents), 'uninstallTool(copilot) must remove copied AGENTS.md');
  }
  const copilotSkills = path.join(tmpHome, '.copilot', 'skills');
  if (fs.existsSync(copilotSkills)) {
    const leftover = fs.readdirSync(copilotSkills).find((n) => {
      try { return fs.lstatSync(path.join(copilotSkills, n)).isSymbolicLink(); } catch { return false; }
    });
    assert.ok(!leftover, 'uninstallTool(copilot) must remove skill symlinks');
  }

  // Regression: uninstallTool() only ever touched homeDir. The interactive
  // Uninstall menu (bin/setup.js handleUninstall) never asks global-vs-local
  // and calls uninstallTool(toolId, ROOT) unconditionally — so a *local*
  // install (`bigpowers install` → Local) was reported "removed" while every
  // local symlink survived, for every tool. Verify local install/uninstall
  // round-trips for tools spanning each install shape: skill-symlink dir
  // (pi, claude), single linked dir (cursor, gemini), and a linked file
  // (codex AGENTS.md).
  const { installLocal } = require('../scripts/lib/install-helpers.js');
  const savedCwd = process.cwd();
  const tmpCwd = mkdtempSync(path.join(os.tmpdir(), 'bp-install-helpers-local-'));
  try {
    process.chdir(tmpCwd);

    installLocal({ id: 'pi', name: 'pi' }, ROOT);
    // pi scans <cwd>/.pi/skills for project resources; .pi/agent/skills is
    // only the user-global dir and is never scanned as a project path (#220).
    const localPiSkills = path.join(tmpCwd, '.pi', 'skills');
    const localPiSample = fs.readdirSync(localPiSkills).find((n) => {
      try { return fs.lstatSync(path.join(localPiSkills, n)).isSymbolicLink(); } catch { return false; }
    });
    assert.ok(localPiSample, 'local pi install must create at least one skill symlink');
    uninstallTool('pi', ROOT);
    assert.ok(
      !fs.existsSync(path.join(localPiSkills, localPiSample)),
      'uninstallTool(pi) must also remove LOCAL (cwd) skill symlinks, not just global'
    );

    installLocal({ id: 'claude', name: 'Claude Code' }, ROOT);
    const localClaudeSkills = path.join(tmpCwd, '.claude', 'skills');
    const localClaudeSample = fs.readdirSync(localClaudeSkills).find((n) => {
      try { return fs.lstatSync(path.join(localClaudeSkills, n)).isSymbolicLink(); } catch { return false; }
    });
    assert.ok(localClaudeSample, 'local claude install must create at least one skill symlink');
    uninstallTool('claude', ROOT);
    assert.ok(
      !fs.existsSync(path.join(localClaudeSkills, localClaudeSample)),
      'uninstallTool(claude) must also remove LOCAL (cwd) skill symlinks, not just global'
    );

    installLocal({ id: 'cursor', name: 'Cursor' }, ROOT);
    const localCursorRules = path.join(tmpCwd, '.cursor', 'rules');
    assert.ok(fs.lstatSync(localCursorRules).isSymbolicLink(), 'local cursor install must symlink .cursor/rules');
    uninstallTool('cursor', ROOT);
    assert.ok(!fs.existsSync(localCursorRules), 'uninstallTool(cursor) must remove LOCAL .cursor/rules symlink');

    installLocal({ id: 'gemini', name: 'Gemini' }, ROOT);
    const localGeminiExt = path.join(tmpCwd, '.gemini', 'extensions', 'bigpowers');
    assert.ok(fs.lstatSync(localGeminiExt).isSymbolicLink(), 'local gemini install must symlink extensions/bigpowers');
    uninstallTool('gemini', ROOT);
    assert.ok(!fs.existsSync(localGeminiExt), 'uninstallTool(gemini) must remove LOCAL extensions/bigpowers symlink');

    installLocal({ id: 'codex', name: 'Codex' }, ROOT);
    const localCodexAgents = path.join(tmpCwd, '.codex', 'AGENTS.md');
    assertLinkedFile(localCodexAgents, path.join(ROOT, 'templates', 'codex', 'AGENTS.md'),
      'local codex install must link AGENTS.md');
    uninstallTool('codex', ROOT);
    assert.ok(!fs.existsSync(localCodexAgents), 'uninstallTool(codex) must remove LOCAL AGENTS.md');
  } finally {
    process.chdir(savedCwd);
    rmSync(tmpCwd, { recursive: true, force: true });
  }

  // Guard against future drift: assert the menu's supported set matches the
  // uninstall switch. Any id in SUPPORTED_IDS with no uninstall case regresses
  // this bug (silent no-op reported as success).
  const helpersSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'install-helpers.js'), 'utf8');
  const uninstallBody = helpersSrc.slice(helpersSrc.indexOf('function uninstallTool'));
  // e90s04: setup's supported set comes from distribution-targets.yaml via setup-catalogue.
  const { SUPPORTED_IDS } = require(path.join(ROOT, 'scripts', 'lib', 'setup-catalogue')).setupCatalogue(ROOT);
  const supportedIds = [...SUPPORTED_IDS];
  assert.ok(supportedIds.length > 0, 'setup-catalogue must report supported tools');
  for (const id of supportedIds) {
    assert.ok(
      new RegExp(`case '${id}':`).test(uninstallBody),
      `uninstallTool must handle '${id}' (listed in SUPPORTED_IDS) — else uninstall silently no-ops`
    );
  }

  const installPaths = [
    path.join(ROOT, 'scripts', 'install.sh'),
    ...fs.readdirSync(path.join(ROOT, 'scripts', 'lib'))
      .filter((n) => n.startsWith('install-targets-') && n.endsWith('.sh'))
      .map((n) => path.join(ROOT, 'scripts', 'lib', n)),
  ];
  const installSh = installPaths.map((p) => fs.readFileSync(p, 'utf8')).join('\n');
  assert.ok(
    !/link "\$REPO_ROOT\/skills\/guard-git\/scripts\/block-dangerous-git\.sh"/.test(installSh),
    'install surface must not link the global Claude git guard'
  );
  assert.ok(
    !/PreToolUse \+= \[[^\n]*block-dangerous-git/.test(installSh),
    'install surface must not register block-dangerous-git.sh as a PreToolUse hook'
  );
  assert.ok(
    !/REPO_ROOT\/guard-git\//.test(installSh),
    'install surface must not reference bare guard-git/ path'
  );

  // story: BUG-2026-08-07-gemini-hooks-missing-npm-package
  // The npm tarball must ship every path the installer hard-links from the
  // package root. .npmignore edits that strip installer-referenced paths are
  // regressions (Gemini hooks "Hook source missing" on global npm installs).
  {
    const npmignore = fs
      .readFileSync(path.join(ROOT, '.npmignore'), 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const critical = [
      '.gemini/extensions/bigpowers/hooks/session-start',
      '.gemini/extensions/bigpowers/hooks/run-hook.cmd',
      '.gemini/extensions/bigpowers/hooks/before-tool-git-guard.sh',
      '.cursor/rules',
      '.pi/skills',
      '.mcp.json',
      'bigpowers-mcp/build/index.js',
      'skills/audit-code/SKILL.md',
      'docs/templates/ci/github/test-build-release-node.yml',
    ];
    const isIgnored = (p) =>
      npmignore.some((pat) => {
        const pp = pat.replace(/\/+$/, '');
        return p === pp || p.startsWith(pp + '/') || p.split('/').includes(pp);
      });
    for (const p of critical) {
      assert.ok(
        !isIgnored(p),
        `.npmignore must not exclude installer-referenced path: ${p} (BUG-2026-08-07)`
      );
    }
  }

  // story: #113 — wire-ci templates must actually ship in the npm tarball.
  // The .npmignore pattern check above is necessary but not sufficient (it
  // cannot model gitignore negation); prove it with a real pack listing.
  {
    const { execSync } = require('child_process');
    const packOut = execSync('npm pack --dry-run 2>&1', {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    });
    for (const tpl of [
      '.mcp.json',
      'bigpowers-mcp/build/index.js',
      'docs/templates/ci/github/test-build-release-node.yml',
      'docs/templates/ci/github/test-build-release-rust.yml',
      'docs/templates/ci/github/test-build-release-python.yml',
      'docs/templates/ci/github/test-build-release-go.yml',
      'docs/templates/AGENTS.md',
    ]) {
      assert.ok(
        packOut.includes(tpl),
        `npm tarball must include ${tpl} (wire-ci templates, #113)`
      );
    }
  }

  // story: BUG-2026-08-31-pi-scripts-provisioning (#116)
  // A package consumer project needs bigpowers' scripts/ + specs/ scaffolding
  // so SKILL.md bodies ("bash scripts/run-skill-verify.sh") and verify gates
  // ("test -f scripts/... && test -d specs/bugs") resolve outside a checkout.
  {
    const { initProject, initProjectRemove } = require('../scripts/lib/install-helpers.js');
    const savedInitCwd = process.cwd();
    const consumerDir = mkdtempSync(path.join(os.tmpdir(), 'bp-init-project-'));
    try {
      process.chdir(consumerDir);

      // (a) init provisions scripts/ + specs/ scaffolding
      initProject(ROOT);
      assert.ok(
        fs.lstatSync(path.join(consumerDir, 'scripts')).isSymbolicLink(),
        'init must symlink scripts/ into the consumer project'
      );
      assert.strictEqual(
        fs.readlinkSync(path.join(consumerDir, 'scripts')),
        path.join(ROOT, 'scripts'),
        'scripts symlink must point at the package scripts tree'
      );
      assert.ok(
        fs.existsSync(path.join(consumerDir, 'scripts', 'run-skill-verify.sh')),
        'scripts/run-skill-verify.sh must resolve through the link (skill verify gate)'
      );
      assert.ok(
        fs.existsSync(path.join(consumerDir, 'specs', 'bugs')),
        'init must scaffold specs/bugs (fix-bug verify gate probes it)'
      );
      assert.ok(
        fs.existsSync(path.join(consumerDir, 'specs', 'verifications')),
        'init must scaffold specs/verifications'
      );

      // (b) init --remove cleans managed artifacts only
      initProjectRemove(ROOT);
      assert.ok(
        !fs.existsSync(path.join(consumerDir, 'scripts')),
        'init --remove must remove the managed scripts symlink'
      );
      assert.ok(
        !fs.existsSync(path.join(consumerDir, 'specs')),
        'init --remove must remove the untouched scaffolded specs tree'
      );

      // (c) refuses a pre-existing non-managed scripts/ (never clobbers)
      fs.mkdirSync(path.join(consumerDir, 'scripts'));
      fs.writeFileSync(path.join(consumerDir, 'scripts', 'mine.sh'), 'echo mine\n');
      assert.throws(
        () => initProject(ROOT),
        /Refusing to replace/,
        'init must refuse a user-owned scripts/ dir'
      );
      assert.ok(
        fs.existsSync(path.join(consumerDir, 'scripts', 'mine.sh')),
        'user-owned scripts/ content must survive the refusal'
      );
    } finally {
      process.chdir(savedInitCwd);
      rmSync(consumerDir, { recursive: true, force: true });
    }

    // (d) CLI dispatch drift guard: `bigpowers init` must stay wired
    const bigpowersSrc = fs.readFileSync(path.join(ROOT, 'bin', 'bigpowers.js'), 'utf8');
    assert.ok(
      /'init'/.test(bigpowersSrc),
      "bin/bigpowers.js must dispatch the 'init' command"
    );
    assert.ok(
      fs.existsSync(path.join(ROOT, 'bin', 'init.js')),
      'bin/init.js must exist'
    );
  }

  // story: BUG-2026-08-31-pi-scripts-provisioning (follow-up from PR #114 review)
  // The managed-symlink check must not treat a string-prefix sibling of the
  // package root (e.g. <ROOT>-evil) as managed — needs a path-separator boundary.
  {
    const dst = path.join(tmpHome, 'prefix-boundary-hook.sh');
    if (isWindows) {
      fs.writeFileSync(dst, 'foreign\n'); // Windows cannot make this link unprivileged
    } else {
      fs.symlinkSync(path.join(`${ROOT}-evil`, 'x.sh'), dst); // dangling foreign link
    }
    assert.throws(
        () => linkHook(rtkSrc, dst),
        /Refusing to replace/,
        'managed-symlink check must require a path-separator boundary (prefix sibling is NOT managed)'
      );
  }

  console.log('test-install-helpers: ALL PASS');
} finally {
  rmSync(tmpHome, { recursive: true, force: true });
}

// story: BUG-2026-12-07-setup-renders-at-install
// A published package is rendered at `prepack` time. setup must link it, not
// re-render it (the render needs python3 + bash adapters on the user's machine).
// A clone without the stamp still renders, so maintainer installs keep working.
(async () => {
  const { syncAndInstall } = require('../scripts/lib/install-run.js');
  const { writeStamp, isPrerendered } = require('../scripts/lib/render-stamp.js');
  const pkgRoot = mkdtempSync(path.join(os.tmpdir(), 'bp-prerendered-'));
  const silentUi = { start() {}, message() {}, stop() {} };
  const run = async () => {
    const calls = { render: 0, install: 0 };
    await syncAndInstall({ scope: 'global', tools: ['claude'] }, {
      root: pkgRoot,
      catalogue: [{ id: 'claude', name: 'Claude Code', globalPath: '~/.claude' }],
      installGlobal: () => { calls.install += 1; },
      installLocal: () => { calls.install += 1; },
      uninstallTool: () => {},
      runInheritedAsync: async () => { calls.render += 1; return ''; },
      ui: silentUi,
      hadExisting: false,
    });
    return calls;
  };
  try {
    fs.writeFileSync(path.join(pkgRoot, 'package.json'), JSON.stringify({ version: '9.9.9' }));
    assert.strictEqual(isPrerendered(pkgRoot), false, 'no stamp: not pre-rendered');
    assert.deepStrictEqual(await run(), { render: 1, install: 1 }, 'git clone (no stamp) must render');

    writeStamp(pkgRoot);
    assert.strictEqual(isPrerendered(pkgRoot), true, 'stamp for this version: pre-rendered');
    assert.deepStrictEqual(await run(), { render: 0, install: 1 }, 'packaged install must not render');

    fs.writeFileSync(path.join(pkgRoot, 'package.json'), JSON.stringify({ version: '9.9.10' }));
    assert.deepStrictEqual(await run(), { render: 1, install: 1 }, 'stamp from another version must render');

    const scripts = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts;
    assert.match(scripts.prepack || '', /sync-skills\.sh --distribute-only.*render-stamp\.js --write/,
      'prepack must render and then write the stamp');
    assert.match(scripts.postpack || '', /render-stamp\.js --remove/, 'postpack must remove the stamp');
    console.log('test-install-helpers: prerendered install PASS');
  } finally {
    rmSync(pkgRoot, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
