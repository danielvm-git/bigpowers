#!/usr/bin/env node
// story: e95s01
/*
 * The one judge behind every host git guard: it asks hooks/pre-tool-use.sh, so a host guard cannot
 * disagree with the Claude guard. The guard is run as `cursor`: exit 2 on a block, and a deny where
 * Claude Code would ask (a production deploy), because these hosts have no reliable ask.
 *
 * CLI:  node host-judge.js --format hook|hermes|exit2|gemini   (stdin: the host's JSON payload)
 *   hook    {"decision":"block","reason":...,"hookVersion":"1.0.0"}, nothing to allow
 *   hermes  {"decision":"block","reason":...}, nothing to allow
 *   exit2   reason on stderr and exit 2, exit 0 to allow
 *   gemini  {"decision":"deny"|"allow"}, exit 0 always
 * --rm-root also blocks `rm -rf /`, which the host templates did before e95s01.
 */
'use strict';
const path = require('path');
const { spawnSync } = require('child_process');

const HOOK = path.resolve(__dirname, '../../hooks/pre-tool-use.sh');
const TIMEOUT_MS = 20000;

/** One shell word, so that an argv array reads as the command it runs. */
const quote = (word) => `'${String(word).replace(/'/g, `'\\''`)}'`;

/** { command, cwd } of a host payload; throws when the payload cannot be read. */
function readPayload(text) {
  const payload = JSON.parse(text);
  const input = payload.tool_input || {};
  const info = payload.tool_info || {};
  let command = input.command ?? input.cmd ?? payload.command ?? info.command_line ?? '';
  if (Array.isArray(command)) command = command.map(quote).join(' ');
  if (typeof command !== 'string') throw new Error('the command is not a string');
  return { command, cwd: input.workdir || input.cwd || info.cwd || payload.cwd || '' };
}

/** The reason to block `command`, or null to allow it. */
function judge(command, cwd) {
  const run = spawnSync('bash', [HOOK], {
    input: JSON.stringify({ command, cwd }),
    encoding: 'utf8',
    env: { ...process.env, GIT_GUARDRAILS_MODE: 'cursor' },
    timeout: TIMEOUT_MS,
  });
  if (run.status === 0) return null;
  const said = (run.stderr || '').trim();
  if (run.status === 2) return said || 'BLOCKED by the bigpowers guard';
  return `BLOCKED: the bigpowers guard could not judge this command (${run.error?.message || said || `exit ${run.status}`})`;
}

function report(format, reason) {
  if (format === 'gemini') {
    console.log(JSON.stringify(reason ? { decision: 'deny', reason } : { decision: 'allow' }));
  } else if (!reason) {
    return;
  } else if (format === 'exit2') {
    process.stderr.write(`${reason}\n`);
    process.exitCode = 2;
  } else {
    const version = format === 'hook' ? { hookVersion: '1.0.0' } : {};
    console.log(JSON.stringify({ decision: 'block', reason, ...version }));
  }
}

function main(argv) {
  const format = argv[argv.indexOf('--format') + 1];
  let reason;
  try {
    const { command, cwd } = readPayload(require('fs').readFileSync(0, 'utf8'));
    if (argv.includes('--rm-root') && command.includes('rm -rf /')) reason = 'BLOCKED: dangerous command pattern';
    else reason = command ? judge(command, cwd) : null;
  } catch (error) {
    reason = `BLOCKED: the bigpowers guard cannot read this command (${error.message})`;
  }
  report(format, reason);
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { judge, readPayload };
