#!/usr/bin/env node
// story: BUG-2026-12-08-tier1-scripts-need-python
'use strict';
/*
 * bp-yaml — the YAML/JSON helper every consumer-tier script shares, so a user
 * project needs Node only (no python3 + PyYAML). Replaces scripts/yaml-tools.py
 * and the inline `$PYTHON -c "import yaml/json …"` snippets.
 *
 * File commands (YAML or JSON files; keys are dotted paths, e.g. release.version):
 *   get <file> <key>               print the value; exit 1 when the key is missing
 *   has <file> <key>               exit 0 when the key exists, 1 otherwise
 *   set <file> <key> <value>...    set one or more key/value pairs (true/false/numbers/
 *                                  null coerced) in one atomic write
 *   delete <file> <key>            remove one key, atomic write
 *   rename <file> <old> <new>      move a key's value to a new key, atomic write
 *   json <file>                    print the whole file as JSON
 *   frontmatter <file>             print a markdown file's YAML front matter as JSON
 *   parse <file>...                exit 1 (naming the file) if any file fails to parse
 *   validate [specs-dir]           check the required keys of the planning SoT files
 * Stdin commands (JSON on stdin):
 *   field <key>...                 print each key's value on its own line (missing: empty)
 *   len                            print the length of the array/object
 *   lines                          print each array element as one compact JSON line
 *
 * Output: strings print raw; numbers, booleans and null print as YAML scalars;
 * arrays and objects print as compact JSON.
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

class BpYamlError extends Error {
  constructor(message, exitCode = 2) {
    super(message);
    this.exitCode = exitCode;
  }
}

const MISSING = Symbol('missing');
// Load with the CORE schema so timestamps stay strings (never Date objects);
// dump with the default schema so those strings are quoted and YAML 1.1
// readers (PyYAML) also read strings.
const SCHEMA = yaml.CORE_SCHEMA;

function loadFile(file) {
  if (!fs.existsSync(file)) return {};
  const text = fs.readFileSync(file, 'utf8');
  try {
    return (file.endsWith('.json') ? JSON.parse(text) : yaml.load(text, { schema: SCHEMA })) ?? {};
  } catch (err) {
    throw new BpYamlError(`${file}: PARSE ERROR: ${String(err.message).split('\n')[0]}`, 1);
  }
}

/** Write via a temp file + rename, so a reader never sees a truncated file (#181). */
function writeFileAtomic(file, data) {
  const text = file.endsWith('.json')
    ? `${JSON.stringify(data, null, 2)}\n`
    : yaml.dump(data, { lineWidth: 100, noRefs: true, sortKeys: false });
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

const isTraversable = (cur, part) => cur !== null && typeof cur === 'object' && part in cur;

function getPath(data, key) {
  let cur = data;
  for (const part of key.split('.')) {
    if (!isTraversable(cur, part)) return MISSING;
    cur = cur[part];
  }
  return cur;
}

/** Parent object of a dotted key, creating intermediate objects as needed. */
function parentFor(data, key) {
  const parts = key.split('.');
  let cur = data;
  for (const part of parts.slice(0, -1)) {
    if (cur[part] === null || typeof cur[part] !== 'object') cur[part] = {};
    cur = cur[part];
  }
  return [cur, parts[parts.length - 1]];
}

/** yaml-tools.py coercion (booleans, ints, floats, else a string), plus null/~ as null. */
function coerce(value) {
  if (value === 'null' || value === '~') return null;
  if (/^(true|false)$/i.test(value)) return value.toLowerCase() === 'true';
  if (/^[+-]?\d+$/.test(value)) return Number.parseInt(value, 10);
  if (/^[+-]?(\d+\.\d*|\.\d+|\d+)([eE][+-]?\d+)?$/.test(value)) return Number(value);
  return value.replace(/^["']+|["']+$/g, '');
}

function format(value) {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function readStdinJson() {
  const text = fs.readFileSync(0, 'utf8');
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new BpYamlError(`stdin: invalid JSON: ${err.message}`, 1);
  }
}

function frontmatter(file) {
  const text = fs.readFileSync(file, 'utf8');
  const match = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/.exec(text);
  if (!match) return {};
  try {
    return yaml.load(match[1], { schema: SCHEMA }) ?? {};
  } catch (err) {
    throw new BpYamlError(`${file}: PARSE ERROR in front matter: ${String(err.message).split('\n')[0]}`, 1);
  }
}

const REQUIRED_KEYS = {
  'state.yaml': ['active_flow'],
  'release-plan.yaml': ['release', 'release.version', 'epics'],
  'execution-status.yaml': ['development_status'],
};

function validateSpecs(root) {
  const errors = [];
  for (const [name, keys] of Object.entries(REQUIRED_KEYS)) {
    const file = path.join(root, name);
    if (!fs.existsSync(file)) {
      errors.push(`missing: ${file}`);
      continue;
    }
    try {
      const data = loadFile(file);
      for (const key of keys) if (getPath(data, key) === MISSING) errors.push(`${file}: missing key '${key}'`);
    } catch (err) {
      errors.push(err.message);
    }
  }
  return errors;
}

const fileCommands = {
  get([file, key]) {
    const value = getPath(loadFile(file), key);
    if (value === MISSING) throw new BpYamlError(`${file}: missing key '${key}'`, 1);
    return format(value);
  },
  has([file, key]) {
    if (getPath(loadFile(file), key) === MISSING) throw new BpYamlError('', 1);
    return null;
  },
  set([file, ...pairs]) {
    if (pairs.length % 2) throw new BpYamlError(`bp-yaml set: key '${pairs[pairs.length - 1]}' has no value`);
    const data = loadFile(file);
    for (let i = 0; i < pairs.length; i += 2) {
      const [parent, last] = parentFor(data, pairs[i]);
      parent[last] = coerce(pairs[i + 1]);
    }
    writeFileAtomic(file, data);
    return null;
  },
  delete([file, key]) {
    const data = loadFile(file);
    const parts = key.split('.');
    const parent = parts.length > 1 ? getPath(data, parts.slice(0, -1).join('.')) : data;
    if (parent !== null && typeof parent === 'object') delete parent[parts[parts.length - 1]];
    writeFileAtomic(file, data);
    return null;
  },
  rename([file, oldKey, newKey]) {
    const data = loadFile(file);
    const value = getPath(data, oldKey);
    if (value === MISSING) throw new BpYamlError(`${file}: missing key '${oldKey}'`, 1);
    const [oldParent, oldLast] = parentFor(data, oldKey);
    delete oldParent[oldLast];
    const [newParent, newLast] = parentFor(data, newKey);
    newParent[newLast] = value;
    writeFileAtomic(file, data);
    return null;
  },
  json: ([file]) => JSON.stringify(loadFile(file)),
  frontmatter: ([file]) => JSON.stringify(frontmatter(file)),
  parse(files) {
    for (const file of files) loadFile(file);
    return null;
  },
  validate([root = 'specs']) {
    const errors = validateSpecs(root);
    if (errors.length) throw new BpYamlError(errors.join('\n'), 1);
    return 'OK';
  },
};

const stdinCommands = {
  field(keys) {
    const data = readStdinJson();
    return keys.map((key) => {
      const value = getPath(data, key);
      return value === MISSING ? '' : format(value);
    }).join('\n');
  },
  len() {
    const data = readStdinJson();
    return String(Array.isArray(data) ? data.length : Object.keys(data ?? {}).length);
  },
  lines() {
    const data = readStdinJson();
    return (Array.isArray(data) ? data : []).map((item) => JSON.stringify(item)).join('\n');
  },
};

const MIN_ARGS = { get: 2, has: 2, set: 3, delete: 2, rename: 3, json: 1, frontmatter: 1, parse: 1, field: 1 };

function run(argv) {
  const [command, ...args] = argv;
  const handler = fileCommands[command] || stdinCommands[command];
  if (!handler) throw new BpYamlError(`usage: bp-yaml <command> … (unknown command: ${command ?? '(none)'})`);
  if (args.length < (MIN_ARGS[command] || 0)) {
    throw new BpYamlError(`bp-yaml ${command}: expected ${MIN_ARGS[command]} argument(s), got ${args.length}`);
  }
  return handler(args);
}

module.exports = { yaml, run, coerce, getPath, loadFile, frontmatter, validateSpecs, writeFileAtomic, BpYamlError };

if (require.main === module) {
  try {
    const out = run(process.argv.slice(2));
    if (out !== null && out !== '') process.stdout.write(`${out}\n`);
  } catch (err) {
    if (!(err instanceof BpYamlError)) throw err;
    if (err.message) process.stderr.write(`bp-yaml: ${err.message}\n`);
    process.exit(err.exitCode);
  }
}
