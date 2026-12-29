#!/usr/bin/env node
// story: e95s04
'use strict';
/*
 * Leftover duplicate copies of bigpowers on a live machine (GH #214 --verify, GH #216 doctor).
 *
 * Usage: node scripts/lib/distribution-leftovers.js <repo_root> <home>
 * Prints one tab-separated line per leftover: <host>\t<path>\t<reason>. Prints nothing when there is none.
 * Read-only. The hosts, their paths and their modes come from distribution-targets.yaml.
 *
 * A leftover is a copy standing where bigpowers should have a link. It is never a user's own file:
 * only names that are bigpowers skills count.
 *   skill-links  a real directory (not a link) in the host's path named like a bigpowers skill
 *   rule-links   a regular file in the host's path whose name, minus its extension, is a bigpowers skill
 *   dir-link     the host's path is a real directory that holds bigpowers skills (a copy of the tree);
 *                a real directory of the user's own files is left alone
 *   file-link    not checked: a real file there is the user's own instruction file
 * ~/.agents/skills is a discovery root several hosts scan and no host in the manifest owns, so any
 * bigpowers entry there (a link into a bigpowers tree, or a copy) is reported. That is a judgement about the
 * manifest, not proof of harm: a user who put it there on purpose can leave it, and gets the path to decide.
 */
const fs = require('fs');
const path = require('path');
const { installHosts } = require('./distribution-targets');

function skillNames(repoRoot) {
  const dir = path.join(repoRoot, 'skills');
  try {
    return new Set(fs.readdirSync(dir).filter((n) => fs.existsSync(path.join(dir, n, 'SKILL.md'))));
  } catch {
    return new Set();
  }
}

const lstat = (p) => { try { return fs.lstatSync(p); } catch { return null; } };
const list = (p) => { try { return fs.readdirSync(p); } catch { return []; } };
const stem = (name) => name.replace(/\.[^.]+$/, '');
const intoBigpowers = (p) => { try { return /(^|\/)bigpowers(\/|$)/.test(fs.realpathSync(p)); } catch { return false; } };

function leftoversFor(host, home, skills) {
  const base = path.join(home, host.path);
  const found = [];
  const add = (p, reason) => found.push([host.id, p, reason]);
  const st = lstat(base);
  if (!st) return found;
  if (host.mode === 'skill-links' && st.isDirectory()) {
    for (const name of list(base)) {
      const p = path.join(base, name);
      const s = lstat(p);
      if (s && !s.isSymbolicLink() && s.isDirectory() && skills.has(name)) {
        add(p, `a copied directory of the skill ${name}, not a link into bigpowers`);
      }
    }
  } else if (host.mode === 'rule-links' && st.isDirectory()) {
    for (const name of list(base)) {
      const p = path.join(base, name);
      const s = lstat(p);
      if (s && !s.isSymbolicLink() && s.isFile() && skills.has(stem(name))) {
        add(p, `a copied rule file of the skill ${stem(name)}, not a link into bigpowers`);
      }
    }
  } else if (host.mode === 'dir-link' && !st.isSymbolicLink() && st.isDirectory()) {
    const holds = (d) => list(d).some((n) => skills.has(stem(n)));
    if (holds(base) || holds(path.join(base, 'skills'))) {
      add(base, 'a real directory holding bigpowers skills where a link to the rendered tree belongs');
    }
  }
  return found;
}

function agentsRootLeftovers(home, skills) {
  const base = path.join(home, '.agents', 'skills');
  const found = [];
  for (const name of list(base)) {
    const p = path.join(base, name);
    const s = lstat(p);
    if (!s) continue;
    if (s.isSymbolicLink() ? intoBigpowers(p) : (s.isDirectory() && skills.has(name))) {
      found.push(['agents', p, 'a bigpowers skill in ~/.agents/skills, a discovery root no host in distribution-targets.yaml owns; a host that scans it loads the skill a second time']);
    }
  }
  return found;
}

function main(argv) {
  const [repoRoot, home] = argv;
  if (!repoRoot || !home) {
    process.stderr.write('usage: distribution-leftovers.js <repo_root> <home>\n');
    return 64;
  }
  const skills = skillNames(repoRoot);
  const out = [];
  for (const host of installHosts(repoRoot)) out.push(...leftoversFor(host, home, skills));
  out.push(...agentsRootLeftovers(home, skills));
  for (const [host, p, reason] of out) process.stdout.write(`${host}\t${p}\t${reason}\n`);
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { leftoversFor, agentsRootLeftovers };
