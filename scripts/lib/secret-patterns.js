// story: e86s03
'use strict';
/*
 * What a leaked credential looks like. Only formats with a fixed prefix or name are listed: a plain
 * `password = "..."` is left out, because it matches far more test data than secrets.
 * A finding never carries the value, only its rule, its line and a fingerprint.
 */
const crypto = require('crypto');

// `body` is the random part: a placeholder such as `ghp_xxxx` has the shape but not the randomness.
const RULES = [
  ['aws-access-key', /\b(?:AKIA|ASIA)(?<body>[A-Z2-7]{16})\b/g],
  ['aws-secret-key', /aws_?secret_?(?:access_?)?key["']?\s*[:=]\s*["']?(?<body>[A-Za-z0-9/+]{40})(?![A-Za-z0-9/+=])/gi],
  ['aws-secret-key', /\bsecretAccessKey["']?\s*[:=]\s*["'](?<body>[A-Za-z0-9/+]{40})["']/g],
  ['github-token', /\b(?:gh[pousr]_(?<body>[A-Za-z0-9]{36,255})|github_pat_(?<body2>[A-Za-z0-9]{22}_[A-Za-z0-9]{59}))\b/g],
  ['gitlab-token', /\bglpat-(?<body>[A-Za-z0-9_-]{20,})/g],
  ['slack-token', /\bxox[abeoprs]-(?:\d+-)+(?<body>[A-Za-z0-9]{16,})/g],
  ['slack-webhook', /hooks\.slack\.com\/services\/T[A-Z0-9]{6,}\/B[A-Z0-9]{6,}\/(?<body>[A-Za-z0-9]{20,})/g],
  ['anthropic-key', /\bsk-ant-[a-z]+\d\d-(?<body>[A-Za-z0-9_-]{80,})/g],
  ['openai-key', /(?<![A-Za-z0-9_-])sk-(?:(?:proj|svcacct|admin)-(?<body>[A-Za-z0-9_-]{40,})|(?<body2>[A-Za-z0-9]{48})(?![A-Za-z0-9_-]))/g],
  ['stripe-key', /\b[sr]k_live_(?<body>[A-Za-z0-9]{20,})/g],
  ['google-api-key', /\bAIza(?<body>[A-Za-z0-9_-]{35})(?![A-Za-z0-9_-])/g],
  ['google-oauth-secret', /\bGOCSPX-(?<body>[A-Za-z0-9_-]{28})/g],
  ['npm-token', /\bnpm_(?<body>[A-Za-z0-9]{36})\b/g],
  ['pypi-token', /\bpypi-AgEIcHlwaS5vcmc(?<body>[A-Za-z0-9_-]{50,})/g],
  ['sendgrid-key', /\bSG\.(?<body>[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/g],
  ['huggingface-token', /\bhf_(?<body>[A-Za-z0-9]{34})\b/g],
  ['digitalocean-token', /\bdo[opr]_v1_(?<body>[a-f0-9]{64})\b/g],
];
const RULE_IDS = [...new Set(['private-key', ...RULES.map(([id]) => id)])];

const MIN_ENTROPY = 3; // bits per character; 16 random base-32 characters give about 3.7
const PLACEHOLDER = /EXAMPLE|(.)\1{5}/i;

/** Shannon entropy of `text` in bits per character. */
function entropy(text) {
  const counts = new Map();
  for (const c of text) counts.set(c, (counts.get(c) ?? 0) + 1);
  return [...counts.values()].reduce((sum, n) => sum - (n / text.length) * Math.log2(n / text.length), 0);
}
const looksRandom = (body) => !PLACEHOLDER.test(body) && entropy(body) >= MIN_ENTROPY;
const fingerprint = (value) => crypto.createHash('sha256').update(value).digest('hex').slice(0, 32);

const KEY_HEADER = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/;
const KEY_BODY = /[A-Za-z0-9+/]{40,}={0,2}/;
const KEY_BODY_LINES = 6; // an encrypted key has up to three header lines and a blank one first

/** The key material after a PEM header on line `i`, or null: a header alone is documentation. */
function keyMaterial(lines, i) {
  const header = KEY_HEADER.exec(lines[i]);
  if (!header) return null;
  // On one line (JSON, .env) the key follows an escaped newline.
  const rest = [lines[i].slice(header.index + header[0].length).replace(/\\r|\\n/g, ' '), ...lines.slice(i + 1, i + 1 + KEY_BODY_LINES)];
  for (const line of rest) {
    if (line.includes('-----END')) return null;
    const body = KEY_BODY.exec(line);
    if (body && looksRandom(body[0])) return body[0];
  }
  return null;
}

/** The secrets in consecutive lines: [{ rule, line, fingerprint }], `line` counted from 1. */
function findSecrets(lines) {
  const found = [];
  lines.forEach((text, i) => {
    const key = text.includes('-----BEGIN') ? keyMaterial(lines, i) : null;
    if (key) found.push({ rule: 'private-key', line: i + 1, fingerprint: fingerprint(key) });
    for (const [rule, pattern] of RULES) {
      for (const match of text.matchAll(pattern)) {
        if (looksRandom(match.groups.body ?? match.groups.body2)) found.push({ rule, line: i + 1, fingerprint: fingerprint(match[0]) });
      }
    }
  });
  return found;
}

module.exports = { findSecrets, RULE_IDS };
