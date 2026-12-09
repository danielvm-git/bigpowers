// story: e48s15
// story: BUG-2026-07-18-setup-pyyaml-missing
'use strict';
// Unit tests for the Node renderer: scripts/lib/srp-engine.js and scripts/lib/link-utils.js.
// Run: node --test tests/srp-engine.test.js   (golden gate srp-engine-unit)

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO = path.resolve(__dirname, '..');
const srp = require(path.join(REPO, 'scripts', 'lib', 'srp-engine.js'));
const { linkRe, MACHINE_PATH_RE, stripCodeSpans, rewriteLinksForPi } = require(path.join(REPO, 'scripts', 'lib', 'link-utils.js'));
const { pyStrip, pySplitlines, pyTitle } = require(path.join(REPO, 'scripts', 'lib', 'py-compat.js'));

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'srp-test-'));
const firstLink = (s) => linkRe().exec(s);

test('stripCodeSpans: fenced block, inline code, real link, offsets', () => {
  const fenced = 'Before.\n```\n[fake](fake.md)\n```\nAfter.';
  assert.ok(!stripCodeSpans(fenced).includes('[fake](fake.md)'));
  assert.equal(stripCodeSpans(fenced).length, fenced.length);

  const inline = 'Use `[x](y.md)` as an example.';
  assert.ok(!stripCodeSpans(inline).includes('[x](y.md)'));
  assert.equal(stripCodeSpans(inline).length, inline.length);

  assert.ok(stripCodeSpans('See [docs](guide.md) for details.').includes('[docs](guide.md)'));
});

test('stripCodeSpans: a ~~~ fence needs a matching ~~~ close', () => {
  const md = '~~~\n[a](a.md)\n```\n[b](b.md)\n~~~\nafter [c](c.md)';
  const shadow = stripCodeSpans(md);
  assert.ok(!shadow.includes('[a](a.md)') && !shadow.includes('[b](b.md)'));
  assert.ok(shadow.includes('[c](c.md)'));
});

test('LINK_RE: plain, titled, fragment, image tail', () => {
  assert.equal(firstLink('[text](target.md)')[2], 'target.md');
  assert.equal(firstLink('[text](target.md "My Title")')[2], 'target.md');
  assert.equal(firstLink('[text](doc.md#section)')[2], 'doc.md#section');
  // An image link has the same syntax; callers must treat it as pass-through.
  assert.ok(firstLink('![alt](image.png)'));
});

test('MACHINE_PATH_RE: machine paths yes, github url no', () => {
  assert.ok(MACHINE_PATH_RE.test('file:///Users/alice/project'));
  assert.ok(MACHINE_PATH_RE.test('/Users/alice/project'));
  assert.ok(MACHINE_PATH_RE.test('/home/alice/project'));
  assert.ok(MACHINE_PATH_RE.test('C:\\Users\\alice'));
  assert.ok(!MACHINE_PATH_RE.test('https://github.com/danielvm-git/bigpowers'));
});

test('rewriteLinksForPi', async (t) => {
  const rw = (body) => rewriteLinksForPi(body, 'my-skill');

  await t.test('leaves external, anchor and absolute links alone', () => {
    for (const body of ['[docs](https://example.com)', '[section](#heading)', '[root](/absolute/path.md)']) {
      assert.equal(rw(body), body);
    }
  });
  await t.test('repoints a relative link at the skills source tree', () => {
    assert.equal(rw('[ref](REFERENCE.md)'), '[ref](../../../skills/my-skill/REFERENCE.md)');
  });
  await t.test('keeps the fragment', () => {
    assert.equal(rw('[s](REFERENCE.md#anchor)'), '[s](../../../skills/my-skill/REFERENCE.md#anchor)');
  });
  await t.test('drops the title attribute with the rewrite', () => {
    assert.equal(rw('[ref](REFERENCE.md "My Title")'), '[ref](../../../skills/my-skill/REFERENCE.md)');
  });
  await t.test('does not rewrite links inside a code block or inline code', () => {
    const out = rw('Real: [ref](REFERENCE.md)\n\n```\n[fake](nowhere.md)\n```\n');
    assert.ok(!out.includes('](REFERENCE.md)'));
    assert.ok(out.includes('[fake](nowhere.md)'));
    const inline = rw('Example: `[x](bad.md)` and real [ref](REFERENCE.md).');
    assert.ok(inline.includes('[x](bad.md)'));
    assert.ok(!inline.includes('](REFERENCE.md)'));
  });
  await t.test('leaves a link that climbs out of the skill tree', () => {
    assert.equal(rw('[x](../../../../escape.md)'), '[x](../../../../escape.md)');
  });
  await t.test('collapses ./ and a trailing slash like os.path.normpath', () => {
    assert.equal(rw('[d](./sub/)'), '[d](../../../skills/my-skill/sub)');
  });
});

test('Python string helpers match Python', () => {
  assert.deepEqual(pySplitlines('a\n\nb\r\nc\u2028d\u0085e\n'), ['a', '', 'b', 'c', 'd', 'e']);
  assert.deepEqual(pySplitlines(''), []);
  assert.equal(pyStrip('\u001f x \u0085'), 'x');
  assert.equal(pyStrip('\ufeffx'), '\ufeffx'); // JS trim() would drop the BOM, Python's strip() keeps it
  assert.equal(pyTitle('plan work k8s e2e'), 'Plan Work K8S E2E');
});

test('resolveBash', async (t) => {
  await t.test('env override wins', () => {
    assert.equal(srp.resolveBash({ BIGPOWERS_BASH: '/custom/bash', PATH: '' }, () => '/usr/bin/bash'), '/custom/bash');
  });
  await t.test('uses the PATH-resolved bash', () => {
    assert.equal(srp.resolveBash({ PATH: '/x' }, () => '/usr/bin/bash'), '/usr/bin/bash');
  });
  await t.test('falls back to the bare name', () => {
    assert.equal(srp.resolveBash({ PATH: '' }, () => null), 'bash');
  });
  await t.test('which finds an executable on PATH', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'tool'), '#!/bin/sh\n', { mode: 0o755 });
    assert.equal(srp.which('tool', { PATH: dir }), path.join(dir, 'tool'));
    assert.equal(srp.which('nope', { PATH: dir }), null);
  });
});

test('dispatchToAdapter passes the resolved bash, not the bare name (Windows WSL stub)', () => {
  const repo = tmp();
  fs.mkdirSync(path.join(repo, 'scripts', 'adapters'), { recursive: true });
  const adapter = path.join(repo, 'scripts', 'adapters', 'fake.sh');
  fs.writeFileSync(adapter, '#!/usr/bin/env bash\n');

  const calls = [];
  const spawn = (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { status: 0, stdout: '', stderr: '' }; };
  const sentinel = path.join(repo, 'git-bash');
  srp.dispatchToAdapter({ name: 'x' }, 'fake', repo, { spawn, bash: sentinel });

  assert.equal(calls[0].cmd, sentinel);
  assert.deepEqual(calls[0].args, [adapter]);
  assert.equal(calls[0].opts.input, JSON.stringify({ name: 'x' }));

  const saved = process.env.BIGPOWERS_BASH;
  process.env.BIGPOWERS_BASH = '/from/env/bash';
  try {
    srp.dispatchToAdapter({ name: 'x' }, 'fake', repo, { spawn });
  } finally {
    if (saved === undefined) delete process.env.BIGPOWERS_BASH; else process.env.BIGPOWERS_BASH = saved;
  }
  assert.equal(calls[1].cmd, '/from/env/bash');
});

test('dispatchToAdapter fails on a missing adapter and on a non-zero exit', () => {
  const repo = tmp();
  assert.throws(() => srp.dispatchToAdapter({}, 'nope', repo, { spawn: () => ({ status: 0 }) }), /adapter not found/);
  fs.mkdirSync(path.join(repo, 'scripts', 'adapters'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'scripts', 'adapters', 'bad.sh'), '');
  assert.throws(
    () => srp.dispatchToAdapter({}, 'bad', repo, { spawn: () => ({ status: 3, stdout: '', stderr: '' }) }),
    (err) => err instanceof srp.SrpError && err.exitCode === 3,
  );
});

test('writeIrStream (#138): NUL-delimited fields in order', () => {
  const records = [{ name: 'demo', description: 'a "demo"', model: 'gpt', body: 'line1\nline2' }];
  const file = srp.writeIrStream(records, { linkRewrite: () => 'PI-BODY' });
  try {
    assert.deepEqual(fs.readFileSync(file), Buffer.from('demo\0a "demo"\0gpt\0line1\nline2\0PI-BODY\0'));
  } finally {
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  }
});

test('writeIrStream encodes non-ASCII as UTF-8', () => {
  const file = srp.writeIrStream([{ name: 'n', description: 'é—', model: '', body: 'b' }], { linkRewrite: () => 'p' });
  try {
    assert.deepEqual(fs.readFileSync(file), Buffer.from('n\0é—\0\0b\0p\0'));
  } finally {
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  }
});

test('renderAll (#138): one process per adapter, not per skill x adapter', async (t) => {
  const records = (n) => Array.from({ length: n }, (_, i) => ({ name: `s${i}`, description: 'd', model: '', body: 'b' }));

  await t.test('spawns once per adapter and removes the stream', () => {
    const spawned = [];
    let written = 0;
    let streamFile;
    const write = (r) => { written += 1; streamFile = srp.writeIrStream(r); return streamFile; };
    srp.renderAll(records(5), ['cursor', 'pi'], REPO, { spawn: (...a) => { spawned.push(a); return { status: 0 }; }, write });
    assert.equal(written, 1);
    assert.equal(spawned.length, 2);
    assert.ok(!fs.existsSync(streamFile));
    assert.equal(spawned[0][2].env.BP_REPO_ROOT, process.env.BP_REPO_ROOT || REPO);
  });
  await t.test('a non-zero adapter throws', () => {
    assert.throws(() => srp.renderAll(records(1), ['cursor'], REPO, { spawn: () => ({ status: 3 }) }), srp.SrpError);
  });
  await t.test('no records spawns nothing', () => {
    srp.renderAll([], ['cursor'], REPO, { spawn: () => assert.fail('spawned') });
  });
  await t.test('a missing adapter throws without spawning', () => {
    assert.throws(
      () => srp.renderAll(records(1), ['not-a-real-adapter'], REPO, { spawn: () => assert.fail('spawned') }),
      /adapter not found/,
    );
  });
});

test('adapter-render-all.sh (#138): one bash process sources the adapter and renders the stream', () => {
  const dir = tmp();
  const stream = path.join(dir, 'ir.bin');
  fs.writeFileSync(stream, Buffer.from(['demo-skill', 'desc', '', 'body text', 'body text'].map((f) => `${f}\0`).join('')));
  const proc = spawnSync('bash', [
    path.join(REPO, 'scripts', 'lib', 'adapter-render-all.sh'),
    path.join(REPO, 'scripts', 'adapters', 'cursor.sh'),
    stream,
  ], { env: { ...process.env, CURSOR_RULES: dir }, encoding: 'utf8' });
  assert.equal(proc.status, 0, proc.stderr);
  assert.ok(fs.existsSync(path.join(dir, 'demo-skill.mdc')));
});

test('parseSkill', async (t) => {
  const skill = (files) => {
    const dir = tmp();
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
    return path.join(dir, 'SKILL.md');
  };

  await t.test('reads front matter, appends the other .md files, drops disable-model-invocation lines', () => {
    const md = skill({
      'SKILL.md': '---\nname: demo\ndescription: "A demo"\n---\n\nBody line\ndisable-model-invocation: true\nlast\n',
      'REFERENCE.md': '\n\nref text\n',
      'A-NOTES.md': 'notes\n',
      '.hidden.md': 'never',
    });
    const s = srp.parseSkill(md);
    assert.deepEqual({ name: s.name, description: s.description, effort: s.effort, model: s.model }, { name: 'demo', description: 'A demo', effort: 'standard', model: '' });
    assert.equal(s.body, 'Body line\nlast\n\n---\n\nnotes\n\n---\n\nref text');
  });
  await t.test('normalises CRLF like a Python text-mode read', () => {
    const s = srp.parseSkill(skill({ 'SKILL.md': '---\r\nname: crlf\r\ndescription: d\r\n---\r\nline1\r\nline2\r\n' }));
    assert.equal(s.name, 'crlf');
    assert.equal(s.body, 'line1\nline2');
  });
  await t.test('keeps a bare date as a string', () => {
    const s = srp.parseSkill(skill({ 'SKILL.md': '---\nname: d\ndescription: 2026-12-08\n---\nb\n' }));
    assert.equal(s.description, '2026-12-08');
  });
  await t.test('rejects a missing file, missing delimiters and a non-mapping', () => {
    assert.throws(() => srp.parseSkill('/no/such/SKILL.md'), /file not found/);
    assert.throws(() => srp.parseSkill(skill({ 'SKILL.md': 'no front matter' })), /invalid SKILL.md format/);
    assert.throws(() => srp.parseSkill(skill({ 'SKILL.md': '---\n- a\n- b\n---\nx' })), /not a dictionary/);
  });
});

test('getActiveAdapters and iterateSkills', () => {
  const repo = tmp();
  assert.deepEqual(srp.getActiveAdapters(repo), ['cursor', 'gemini', 'pi']);
  fs.mkdirSync(path.join(repo, 'scripts'));
  fs.writeFileSync(path.join(repo, 'scripts', 'targets.yaml'),
    'targets:\n  - skill:\n      adapter: pi\n  - skill:\n      adapter: cursor\n  - skill:\n      adapter: pi\n  - skill: null\n');
  assert.deepEqual(srp.getActiveAdapters(repo), ['cursor', 'pi']);

  for (const n of ['b-skill', 'a-skill']) {
    fs.mkdirSync(path.join(repo, 'skills', n), { recursive: true });
    fs.writeFileSync(path.join(repo, 'skills', n, 'SKILL.md'), '---\nname: x\n---\n');
  }
  fs.mkdirSync(path.join(repo, 'skills', 'no-skill-md'));
  assert.deepEqual(srp.iterateSkills(repo).map((p) => path.basename(path.dirname(p))), ['a-skill', 'b-skill']);
});

test('renderOkfConcept writes the concept page', () => {
  const dir = tmp();
  srp.renderOkfConcept({ name: 'plan-work', model: 'sonnet', effort: 'high', description: 'Say "hi" \\ there' }, dir);
  const page = fs.readFileSync(path.join(dir, 'plan-work.md'), 'utf8');
  assert.match(page, /^---\nokf_kind: concept\ntype: Skill\nid: plan-work\ntitle: "Plan Work"\nname: plan-work\ncategory: skills\nmodel: sonnet\neffort: high\nphase: critical-path\n/);
  assert.ok(page.includes('description: "Say \\"hi\\" \\\\ there"'));
  assert.ok(page.includes('**Model:** sonnet'));
  assert.ok(page.endsWith('from skills/plan-work/SKILL.md\n'));

  srp.renderOkfConcept({ name: 'other', model: '', effort: 'standard', description: 'd' }, dir);
  const plain = fs.readFileSync(path.join(dir, 'other.md'), 'utf8');
  assert.ok(plain.includes('phase: utility') && !plain.includes('model:') && !plain.includes('**Model:**'));
});
