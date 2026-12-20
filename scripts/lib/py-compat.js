// story: BUG-2026-12-08-tier1-scripts-need-python
'use strict';
/*
 * py-compat — the few Python behaviours the ported trace/blind-spot engines
 * must keep so their output stays byte-identical to the Python originals:
 * YAML floats that remember they were floats (7.0, not 7), str() of scalars,
 * json.dumps(indent=2) with ensure_ascii, and pathlib suffix/stem rules.
 */

const fs = require('fs');
const path = require('path');
const { yaml } = require('./bp-yaml');

/** A YAML float: keeps Python's repr, so 7.0 prints as 7.0. */
class PyFloat {
  constructor(value) { this.value = value; }
  toString() {
    if (Object.is(this.value, -0)) return '-0.0';
    if (Number.isInteger(this.value) && Math.abs(this.value) < 1e16) return this.value.toFixed(1);
    if (Number.isNaN(this.value)) return 'nan';
    if (!Number.isFinite(this.value)) return this.value > 0 ? 'inf' : '-inf';
    return String(this.value);
  }
  valueOf() { return this.value; }
}

const floatType = new yaml.Type('tag:yaml.org,2002:float', {
  kind: 'scalar',
  resolve: yaml.types.float.resolve,
  construct: (data) => new PyFloat(yaml.types.float.construct(data)),
});
const SCHEMA = yaml.CORE_SCHEMA.extend({ implicit: [floatType] });

/** yaml.safe_load(file) or {}, with floats as PyFloat. Throws on parse errors. */
function loadYaml(file) {
  return yaml.load(fs.readFileSync(file, 'utf8'), { schema: SCHEMA }) ?? {};
}

/** Python str() of a scalar. */
function pyStr(v) {
  if (v === null || v === undefined) return 'None';
  if (v === true) return 'True';
  if (v === false) return 'False';
  return String(v);
}

/** float(x) for a YAML scalar. */
const toFloat = (v) => new PyFloat(Number(v instanceof PyFloat ? v.value : v));

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof PyFloat);

/** json.dumps(value, indent=2) — ensure_ascii, Python float repr. */
function pyDumps(value, indent = '') {
  if (value instanceof PyFloat) return value.toString();
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    const inner = `${indent}  `;
    return `[\n${value.map((v) => inner + pyDumps(v, inner)).join(',\n')}\n${indent}]`;
  }
  if (isPlainObject(value)) {
    const entries = Object.entries(value);
    if (!entries.length) return '{}';
    const inner = `${indent}  `;
    return `{\n${entries.map(([k, v]) => `${inner}${asciiJson(k)}: ${pyDumps(v, inner)}`).join(',\n')}\n${indent}}`;
  }
  if (value === undefined) return 'null';
  return typeof value === 'string' ? asciiJson(value) : JSON.stringify(value);
}

const asciiJson = (s) => JSON.stringify(s)
  .replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** pathlib.PurePath(name).suffix / .stem */
function pySuffix(p) {
  const name = path.basename(p);
  const i = name.lastIndexOf('.');
  return i > 0 && i < name.length - 1 ? name.slice(i) : '';
}
function pyStem(p) {
  const name = path.basename(p);
  const suffix = pySuffix(name);
  return suffix ? name.slice(0, -suffix.length) : name;
}

/** datetime.now(timezone.utc).isoformat() */
const isoNow = () => new Date().toISOString().replace('Z', '000+00:00');

/** First n code points, like Python's s[:n]. */
const pySlice = (s, n) => [...String(s)].slice(0, n).join('');

/**
 * Replace `file` atomically: write a same-directory temp file, fsync it, rename it over the target,
 * then fsync the directory. A reader sees the old text or the new text, never a mix, and an
 * interrupted write never leaves the target truncated (#181). The target's mode is kept.
 */
function writeTextAtomic(file, text) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  let mode;
  try { mode = fs.statSync(file).mode & 0o7777; } catch { /* new file */ }
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.tmp`);
  try {
    const fd = fs.openSync(tmp, 'w', mode);
    try {
      fs.writeFileSync(fd, text);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (mode !== undefined) fs.chmodSync(tmp, mode);
    fs.renameSync(tmp, file);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch { /* already gone */ }
    throw err;
  }
  try {
    const dfd = fs.openSync(dir, 'r');
    try { fs.fsyncSync(dfd); } finally { fs.closeSync(dfd); }
  } catch { /* not every platform can fsync a directory */ }
}

/** round(x, nd): round half to even on the exact binary value, as Python does. */
function pyRound(x, nd) {
  const exact = Math.abs(x).toFixed(100);
  const dot = exact.indexOf('.');
  const tie = exact[dot + nd + 1] === '5' && /^0*$/.test(exact.slice(dot + nd + 2));
  if (!tie) return Number(x.toFixed(nd));
  const kept = nd === 0 ? exact.slice(0, dot) : exact.slice(0, dot + nd + 1);
  const even = Number(kept[kept.length - 1]) % 2 === 0;
  const mag = even ? Number(kept) : Number((Number(kept) + 10 ** -nd).toFixed(nd));
  return x < 0 ? -mag : mag;
}

/** json.dumps(value, separators=(",", ":")): compact, ensure_ascii, Python float repr. */
function pyDumpsCompact(value) {
  if (value instanceof PyFloat) return value.toString();
  if (Array.isArray(value)) return `[${value.map(pyDumpsCompact).join(',')}]`;
  if (isPlainObject(value)) {
    return `{${Object.entries(value).map(([k, v]) => `${asciiJson(k)}:${pyDumpsCompact(v)}`).join(',')}}`;
  }
  if (value === undefined) return 'null';
  return typeof value === 'string' ? asciiJson(value) : JSON.stringify(value);
}

/** repr() of a str or None, as it appears in a Python f-string with !r. */
function pyRepr(v) {
  if (v === null || v === undefined) return 'None';
  const s = String(v);
  const quote = s.includes("'") && !s.includes('"') ? '"' : "'";
  const body = s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t');
  return quote + (quote === "'" ? body.replace(/'/g, "\\'") : body) + quote;
}

/*
 * Python str whitespace (\s, strip(), isspace()) is not JS whitespace: Python adds \x1c-\x1f and
 * \x85, and leaves out \ufeff. PY_WS is a regex class body, for building patterns.
 */
const PY_WS = '\\t\\n\\x0b\\x0c\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
const PY_STRIP = new RegExp(`^[${PY_WS}]+|[${PY_WS}]+$`, 'g');

/** str.strip() */
const pyStrip = (s) => String(s).replace(PY_STRIP, '');

/** str.splitlines(): splits on \n \r \r\n \v \f \x1c-\x1e \x85 \u2028 \u2029, no trailing empty line. */
function pySplitlines(s) {
  const lines = String(s).split(/\r\n|[\n\r\x0b\x0c\x1c-\x1e\x85\u2028\u2029]/);
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** str.title(): a cased letter is upper after an uncased character, lower after a cased one. */
function pyTitle(s) {
  const cased = /[\p{Lu}\p{Ll}\p{Lt}]/u;
  let prevCased = false;
  let out = '';
  for (const ch of String(s)) {
    const isCased = cased.test(ch);
    out += isCased ? (prevCased ? ch.toLowerCase() : ch.toUpperCase()) : ch;
    prevCased = isCased;
  }
  return out;
}

module.exports = {
  PyFloat, loadYaml, pyStr, toFloat, pyDumps, pySuffix, pyStem, isoNow, pySlice, writeTextAtomic,
  PY_WS, pyStrip, pySplitlines, pyTitle, pyRound, pyDumpsCompact, pyRepr,
};
