// story: e48s15
// story: BUG-2026-07-18-setup-pyyaml-missing
'use strict';
/*
 * link-utils — the Markdown link patterns shared by the renderer (srp-engine) and the
 * link gate (check-skill-links), so the rewriter and the gate agree on what a "link" is.
 * Port of link_utils.py and srp_engine_links.py. The character classes use Python's
 * whitespace set (py-compat PY_WS) so matches stay identical to the Python originals.
 */

const path = require('path');
const { PY_WS } = require('./py-compat');

// [text](target) with an optional "title". Group 1: text. Group 2: raw target (may hold #fragment).
const LINK_SRC = `\\[([^\\]]*)\\]\\(([^)${PY_WS}"]+)(?:[${PY_WS}]+"[^"]*")?[${PY_WS}]*\\)`;
/** A fresh global link regex (a shared /g regex keeps lastIndex between uses). */
const linkRe = () => new RegExp(LINK_SRC, 'g');

// Scheme-prefixed URLs are never rewritten or resolved as local files.
const EXTERNAL_RE = /^(https?|ftp|file|mailto):/i;

/** A link target the rewriter and the link gate leave alone: a URL, an in-page anchor or an absolute path. */
const isNonRelative = (target) => EXTERNAL_RE.test(target) || target.startsWith('#') || target.startsWith('/');

// Machine-absolute paths must not appear in skill docs: macOS, Linux, Windows.
const MACHINE_PATH_RE = /file:\/\/\/|\/Users\/|\/home\/|[A-Z]:\\Users/;

// ^ and $ as Python's (?m) means them: only \n is a line break.
const FENCED_BLOCK_RE = new RegExp(`(?<![^\\n])(\`{3,}|~{3,})[^\\n]*\\n[\\s\\S]*?\\n\\1[${PY_WS}]*(?![^\\n])`, 'g');
const INLINE_CODE_RE = /`[^`\n]+`/g;

/** Replace fenced blocks and inline code with spaces. Keeps offsets, so match positions stay valid. */
function stripCodeSpans(text) {
  const blank = (m) => ' '.repeat(m.length);
  return text.replace(FENCED_BLOCK_RE, blank).replace(INLINE_CODE_RE, blank);
}

// os.path.normpath: collapses . and .., drops a trailing slash.
function normpath(p) {
  const n = path.posix.normalize(p);
  return n.length > 1 && n.endsWith('/') ? n.slice(0, -1) : n;
}

/** Repoint relative links so they resolve from .pi/skills/<name>/. Links in code spans stay as they are. */
function rewriteLinksForPi(body, name) {
  const outDir = path.posix.join('.pi', 'skills', name);
  const shadow = stripCodeSpans(body);
  let result = '';
  let last = 0;
  for (const m of shadow.matchAll(linkRe())) {
    result += body.slice(last, m.index);
    const [whole, text, rawTarget] = m;
    last = m.index + whole.length;
    if (isNonRelative(rawTarget)) {
      result += body.slice(m.index, last);
      continue;
    }
    const hash = rawTarget.indexOf('#');
    const pathPart = hash === -1 ? rawTarget : rawTarget.slice(0, hash);
    const fragSuffix = hash === -1 ? '' : rawTarget.slice(hash);
    const resolved = normpath(path.posix.join('skills', name, pathPart));
    if (resolved.startsWith('..')) {
      result += body.slice(m.index, last);
      continue;
    }
    const rel = path.posix.relative(outDir, resolved) || '.';
    result += `[${text}](${rel}${fragSuffix})`;
  }
  return result + body.slice(last);
}

module.exports = { linkRe, isNonRelative, EXTERNAL_RE, MACHINE_PATH_RE, stripCodeSpans, rewriteLinksForPi, normpath };
