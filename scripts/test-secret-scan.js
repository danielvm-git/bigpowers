#!/usr/bin/env node
// story: e86s03
// The secret patterns of scripts/lib/secret-scan.js: what they catch, and what they must leave alone.
// Every value is made at run time, so no file of this repository holds something that looks like a key.
// The git scenarios and the hook envelopes are in scripts/test-secret-hook.sh, which runs this first.
'use strict';
const crypto = require('crypto');
const { findSecrets, RULE_IDS } = require('./lib/secret-scan.js');

const DIGITS = '0123456789';
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ALNUM = `${DIGITS}${UPPER}${UPPER.toLowerCase()}`;
/** `n` characters, evenly drawn from a shuffled alphabet: never a low-entropy value by bad luck. */
function make(n, alphabet = ALNUM) {
  let out = '';
  while (out.length < n) out += [...alphabet].map((c) => [crypto.randomInt(1e9), c]).sort((a, b) => a[0] - b[0]).map((p) => p[1]).join('');
  return out.slice(0, n);
}
const B32 = `${UPPER}234567`;
const HEX = `${DIGITS}abcdef`;
const pem = (kind) => `-----BEGIN ${kind}PRIVATE KEY-----`;

const SECRETS = {
  'private-key': [`${pem('RSA ')}\n${make(64)}\n${make(64)}`, `  key: |\n    ${pem('')}\n    ${make(64)}`,
    `${pem('RSA ')}\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-256-CBC,${make(32, HEX)}\n\n${make(64)}`,
    `{"private_key": "${pem('')}\\n${make(64)}\\n"}`, `${pem('OPENSSH ')}\r\n${make(70)}\r`],
  'aws-access-key': [`AWS_ACCESS_KEY_ID=${'AKIA'}${make(16, B32)}`, `"${'ASIA'}${make(16, B32)}"`],
  'aws-secret-key': [`aws_secret_access_key = ${make(40)}`, `AWS_SECRET_ACCESS_KEY: "${make(38)}/+"`, `secretAccessKey: '${make(40)}'`],
  'github-token': [`token=${'ghp'}_${make(36)}`, `${'gho'}_${make(36)}`, `https://x:${'ghs'}_${make(36)}@github.com/a/b`, `${'github'}_pat_${make(22)}_${make(59)}`],
  'gitlab-token': [`${'glpat'}-${make(20)}`],
  'slack-token': [`${'xoxb'}-${make(12, DIGITS)}-${make(12, DIGITS)}-${make(24)}`],
  'slack-webhook': [`https://hooks.slack.com/${'services'}/T${make(9, UPPER)}/B${make(9, UPPER)}/${make(24)}`],
  'anthropic-key': [`${'sk'}-ant-api03-${make(93)}`],
  'openai-key': [`${'sk'}-proj-${make(120)}`, `OPENAI_API_KEY=${'sk'}-${make(48)}`],
  'stripe-key': [`${'sk'}_live_${make(24)}`, `${'rk'}_live_${make(30)}`],
  'google-api-key': [`${'AIza'}${make(35)}`],
  'google-oauth-secret': [`${'GOCSPX'}-${make(28)}`],
  'npm-token': [`//registry.npmjs.org/:_authToken=${'npm'}_${make(36)}`],
  'pypi-token': [`${'pypi'}-AgEIcHlwaS5vcmc${make(70)}`],
  'sendgrid-key': [`${'SG'}.${make(22)}.${make(43)}`],
  'huggingface-token': [`${'hf'}_${make(34)}`],
  'digitalocean-token': [`${'dop'}_v1_${make(64, HEX)}`],
};

const HARMLESS = [
  // headers without a key, as in docs and code
  pem('RSA '), `Look for \`${pem('')}\` in the diff.`, `if (text.includes('${pem('')}')) return true;`,
  `${pem('')}\nYOUR KEY HERE\n-----END PRIVATE KEY-----`, `-----BEGIN PUBLIC KEY-----\n${make(64)}`, `-----BEGIN CERTIFICATE-----\n${make(64)}`,
  // documented examples and placeholders
  `${'AKIA'}IOSFODNN7EXAMPLE`, `aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCY${'EXAMPLEKEY'}`,
  `${'ghp'}_${'x'.repeat(36)}`, `${'ghp'}_...`, `GITHUB_TOKEN=${'ghp'}_YOUR_TOKEN`, `${'sk'}-${'0'.repeat(48)}`, `${'sk'}-proj-xxxx`,
  `${'sk'}_live_...`, `${'sk'}_test_${make(24)}`, `${'npm'}_${'a'.repeat(36)}`, 'Patterns: `sk-`, `ghp_`, `AKIA`, `xoxb-`, `-----BEGIN`',
  // ordinary high-entropy text
  make(40, HEX), `sha512-${make(86)}==`, `integrity: sha512-${make(86)}==`, crypto.randomUUID(), `data:image/png;base64,${make(400)}`,
  `const id = "${make(64, HEX)}";`, `prefix${'AKIA'}${make(16, B32)}suffix`, `task-${make(48)}`, `disk-${make(48)}`,
  `aws_secret_access_key = process.env.AWS_SECRET_ACCESS_KEY`, 'aws_secret_access_key: ${{ secrets.AWS_SECRET_ACCESS_KEY }}',
  'password = "hunter2"', 'postgres://user:password@localhost:5432/dev', 'npm_config_registry=https://registry.npmjs.org/', 'npm_lifecycle_event',
];

let passed = 0;
let failed = 0;
const verdict = (ok, label) => { if (ok) passed += 1; else { failed += 1; console.log(`  FAIL ${label}`); } };

for (const [rule, texts] of Object.entries(SECRETS)) {
  texts.forEach((text, i) => {
    const found = findSecrets(text.split('\n')).map((f) => f.rule);
    verdict(found.length === 1 && found[0] === rule, `${rule} #${i + 1}: found ${JSON.stringify(found)}`);
  });
}
HARMLESS.forEach((text, i) => {
  const found = findSecrets(text.split('\n')).map((f) => f.rule);
  verdict(found.length === 0, `harmless #${i + 1} (${text.slice(0, 40)}): found ${JSON.stringify(found)}`);
});
verdict(RULE_IDS.every((id) => SECRETS[id]), `every rule has a sample; missing: ${RULE_IDS.filter((id) => !SECRETS[id])}`);
const [sample] = findSecrets([SECRETS['github-token'][0]]);
verdict(sample.line === 1 && /^[0-9a-f]{32}$/.test(sample.fingerprint), 'a finding has a line and a fingerprint');
verdict(!JSON.stringify(sample).includes(SECRETS['github-token'][0].slice(10)), 'a finding does not carry the value');

console.log(`secret-scan table: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
