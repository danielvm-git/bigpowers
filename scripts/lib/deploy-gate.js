#!/usr/bin/env node
// story: e86s04
'use strict';
/*
 * Finds a production deploy in a shell command, so the hooks can ask before it runs.
 *
 * Two kinds of tool: those that deploy to the live target unless told otherwise (ALWAYS: `fly deploy`),
 * and those whose target is only known from the arguments (NAMED: `kubectl apply` must name production).
 * A preview, a staging target, --dry-run and --help never ask. This is a barrier against an accidental
 * deploy, not a boundary: a deploy inside a script with another name is not seen.
 *
 * CLI: the command on standard input. Prints `deploy: <what>`, `approved` or `allow`.
 *   DEPLOY_GATE_DECISION and DEPLOY_GATE_HARNESS say how the calling hook will answer, for the log.
 *   BIGPOWERS_DEPLOY_APPROVED=1 in the hook's own environment is the human's approval: a variable in
 *   the command itself never reaches the hook.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { gitInvocations, tokenize, expandPayloads } = require('./git-argv.js');
const { commandsOf, withoutHeredocText } = require('./shell-commands.js');

const PRODUCTION = new Set(['prod', 'production', 'prd']);
const NOT_PRODUCTION = new Set(['staging', 'stage', 'dev', 'develop', 'development', 'test', 'testing', 'preview',
  'qa', 'uat', 'sandbox', 'local', 'localhost', 'nonprod']);

// Programs whose command follows them: any later word may be the program that runs.
const LAUNCHERS = new Set(['sudo', 'doas', 'env', 'command', 'exec', 'nohup', 'time', 'timeout', 'nice', 'stdbuf',
  'xargs', 'unbuffer', 'rtk', 'doppler', 'dotenv', 'dotenvx', 'op', 'infisical', 'aws-vault', 'bundle', 'poetry', 'uv',
  'pipenv', 'npx', 'pnpx', 'bunx', 'ssh', 'su', 'flock', 'watch', 'tmux', 'screen', 'parallel', 'caffeinate',
  'if', 'then', 'else', 'elif', 'while', 'until', 'do', '{', '!']);
const PACKAGE_MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const INTERPRETERS = new Set(['bash', 'sh', 'zsh', 'node', 'python', 'python3', 'ruby', 'tsx', 'bun', 'deno', '.', 'source']);
const TASK_RUNNERS = new Set(['make', 'just', 'task', 'rake', 'gulp', 'nx', 'turbo', 'composer', 'mise']);

// Subcommands that deploy to the live target by default.
const ALWAYS = {
  vercel: ['promote', 'rollback'],
  fly: ['deploy'], flyctl: ['deploy'],
  wrangler: ['deploy', 'publish', 'pages deploy', 'versions deploy'],
  firebase: ['deploy'],
  railway: ['up'],
  eb: ['deploy'], sam: ['deploy'], cdk: ['deploy'], kamal: ['deploy', 'redeploy', 'rollback'],
  gcloud: ['run deploy', 'app deploy', 'functions deploy'],
  aws: ['ecs update-service', 'lambda update-function-code', 'deploy create-deployment', 'amplify start-deployment'],
  heroku: ['container:release', 'pipelines:promote', 'rollback'],
};
// Subcommands that deploy to production only when an argument says so.
const NAMED = {
  kubectl: ['apply', 'create', 'replace', 'patch', 'set', 'scale', 'delete', 'rollout restart', 'rollout undo'],
  helm: ['upgrade', 'install', 'rollback', 'uninstall'],
  terraform: ['apply', 'destroy'], tofu: ['apply', 'destroy'], terragrunt: ['apply', 'destroy'],
  pulumi: ['up', 'update', 'destroy'],
  serverless: ['deploy'], sls: ['deploy'], sst: ['deploy'],
  aws: ['cloudformation deploy'], docker: ['stack deploy'], cap: [], 'ansible-playbook': [], rsync: [], scp: [],
};
const VERCEL_OTHER = new Set(['alias', 'bisect', 'blob', 'build', 'cache', 'certs', 'cron', 'curl', 'dev', 'dns',
  'domains', 'env', 'git', 'help', 'init', 'inspect', 'integration', 'link', 'list', 'login', 'logout', 'logs', 'ls',
  'project', 'projects', 'pull', 'redirects', 'remove', 'rm', 'switch', 'target', 'teams', 'whoami']);

// Flags whose value names the environment, project or app a deploy goes to.
const TARGET_FLAG = /^(--?(env|environment|stage|project|config|context|namespace|app|profile|branch|stack)|-[ePcans])$/;
const TARGET_VARIABLE = /^[A-Za-z_]*(ENV|ENVIRONMENT|STAGE|TARGET|env|environment|stage|target)=/;
// Words that may stand beside `deploy` in a script name: `deploy:web`, `deploy-all.sh`.
const DEPLOY_COMPANION = new Set([...PRODUCTION, 'live', 'all', 'now', 'web', 'site', 'app', 'api', 'frontend', 'backend',
  'server', 'worker', 'functions', 'infra', 'main', 'release', 'run', 'to', 'sh', 'js', 'mjs', 'ts', 'py', 'rb', 'yml', 'yaml']);
const RELEASE_VERBS = ['deploy', 'release', 'promote', 'rollback', 'ship', 'publish'];

/** The lower-case parts of a word: `ShopStackStaging` and `shop-stack.staging` both hold `staging`. */
const partsOf = (word) => word.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const names = (words, set) => words.some((word) => partsOf(word).some((part) => set.has(part)));
/** A program word without its folder, version (`vercel@latest`) and Windows extension. */
const programName = (word) => word.split('/').pop().replace(/@.*$/, '').replace(/\.(cmd|exe)$/i, '').toLowerCase();

const onlyShows = (args) => args.some((a) => ['--help', '-h', '--dry-run', '--dryrun', '--noop', '--check'].includes(a)
  || /^--dry-run=(?!none$|false$)/.test(a));

/** The values that say where a deploy goes: `--env x`, `--env=x`, `ENV=x`. */
function targets(args, assignments) {
  const out = [...assignments, ...args].filter((w) => TARGET_VARIABLE.test(w)).map((w) => w.slice(w.indexOf('=') + 1));
  args.forEach((a, i) => {
    if (TARGET_FLAG.test(a) && args[i + 1] !== undefined) out.push(args[i + 1]);
    else if (a.includes('=') && TARGET_FLAG.test(a.split('=')[0])) out.push(a.slice(a.indexOf('=') + 1));
  });
  return out;
}

/** True when `args` run `subcommand` (one or more words). A word before it must be a flag's value. */
function runs(args, subcommand) {
  if (subcommand === undefined) return false;
  const want = subcommand.split(' ');
  const words = args.map((word, i) => ({ word, i })).filter(({ word }) => !word.startsWith('-'));
  for (let k = 0; k < words.length; k++) {
    if (want.every((w, n) => words[k + n]?.word === w)) return true;
    if (words[k].i === 0 || !args[words[k].i - 1].startsWith('-')) return false;
  }
  return false;
}

/** True when a script or task name says it deploys: `deploy`, `deploy:prod`, `release:production`. */
function deployName(name) {
  const parts = partsOf(name);
  if (parts.some((p) => NOT_PRODUCTION.has(p)) || parts.length === 0) return false;
  if (parts.includes('deploy') && parts.every((p) => p === 'deploy' || DEPLOY_COMPANION.has(p))) return true;
  return parts[0] !== undefined && RELEASE_VERBS.includes(parts[0]) && parts.some((p) => PRODUCTION.has(p));
}

function vercelDeploys(args) {
  const target = args.some((a, i) => a === '--target=production' || (a === '--target' && args[i + 1] === 'production'));
  if (!args.includes('--prod') && !target) return false;
  const first = args.find((a, i) => !a.startsWith('-') && (i === 0 || !args[i - 1].startsWith('-')));
  return !VERCEL_OTHER.has(first);
}

/** The deploy that a script or task name starts, or null. */
function scriptRule(name, args, assignments) {
  if (name === undefined || !deployName(name) || names(targets(args, assignments), NOT_PRODUCTION)) return null;
  return `deploy script ${path.basename(name)}`;
}

/** The subcommands of `tool` in a table above; undefined when the tool is not in it. */
const subcommandsOf = (table, tool) => (Object.prototype.hasOwnProperty.call(table, tool) ? table[tool] : undefined);

/** The deploy a platform tool runs, or null. */
function toolRule(tool, args, assignments) {
  if (tool === 'vercel' && vercelDeploys(args)) return 'vercel production deploy';
  if ((tool === 'netlify' || tool === 'ntl') && runs(args, 'deploy')) {
    return args.some((a) => ['--prod', '-p', '--prod-if-unlocked'].includes(a)) ? 'netlify production deploy' : null;
  }
  const always = (subcommandsOf(ALWAYS, tool) ?? []).find((sub) => runs(args, sub));
  if (always) {
    const where = tool === 'cdk' ? args : targets(args, assignments);
    if (names(where, NOT_PRODUCTION) && !names(where, PRODUCTION)) return null;
    return `${tool} ${always}`;
  }
  if (tool === 'gh' && runs(args, 'workflow run')) {
    const named = args.slice(args.indexOf('run') + 1);
    return named.some(deployName) || names(named, PRODUCTION) ? 'gh workflow run of a deploy workflow' : null;
  }
  const subs = subcommandsOf(NAMED, tool);
  if (!subs || (subs.length && !subs.some((sub) => runs(args, sub)))) return null;
  // skills/deploy copies over SSH with DEPLOY_SSH_* variables.
  const production = names([...args, ...assignments], PRODUCTION) || args.some((a) => a.includes('DEPLOY_SSH_'));
  return production ? `${tool} on production` : null;
}
/** What the command `words[at]` deploys, or null. */
function ruleAt(words, at, assignments) {
  const args = words.slice(at + 1);
  if (/^\$\{?DEPLOY_COMMAND\b/.test(words[at])) return 'DEPLOY_COMMAND';
  if (onlyShows(args)) return null;
  const tool = programName(words[at]);
  if (PACKAGE_MANAGERS.has(tool)) return packageRule(tool, args, assignments);
  if (INTERPRETERS.has(tool)) {
    const script = args.findIndex((a) => !a.startsWith('-'));
    return script < 0 ? null : scriptRule(path.basename(args[script]), args.slice(script + 1), assignments);
  }
  if (TASK_RUNNERS.has(tool)) {
    const task = args.find((a) => !a.startsWith('-') && !a.includes('=') && deployName(a));
    return scriptRule(task, args, assignments);
  }
  // A script run by its path; a bare `deploy` on PATH counts too.
  const script = words[at].includes('/') || tool === 'deploy' ? scriptRule(tool, args, assignments) : null;
  return toolRule(tool, args, assignments) ?? script;
}

/** npm run deploy, yarn deploy, pnpm dlx vercel --prod, npm exec vercel -- --prod. */
function packageRule(manager, args, assignments) {
  const verb = args.findIndex((a) => !a.startsWith('-'));
  if (verb < 0) return null;
  const rest = args.slice(verb + 1);
  if (['exec', 'dlx', 'x'].includes(args[verb])) return launchedRule(rest, assignments);
  if (['run', 'run-script'].includes(args[verb])) return scriptRule(rest.find((a) => !a.startsWith('-')), rest, assignments);
  if (manager === 'npm') return null;
  // `pnpm deploy` is a command of pnpm itself: it copies a package to a folder.
  const script = manager === 'pnpm' && args[verb] === 'deploy' ? null : scriptRule(args[verb], rest, assignments);
  return script ?? toolRule(programName(args[verb]), rest, assignments);
}

// The program of a launcher stands near its start; a word list of any length must not take minutes.
const MAX_LAUNCHER_WORDS = 64;

/** The deploy that a launcher starts: any of its words may be the program. */
function launchedRule(words, assignments) {
  for (let i = 0; i < Math.min(words.length, MAX_LAUNCHER_WORDS); i++) {
    const nested = /\s/.test(words[i]) ? deployRule(words[i]) : null;
    const rule = nested ?? ruleAt(words, i, [...assignments, ...words.slice(0, i)]);
    if (rule) return rule;
  }
  return null;
}

function commandRule(words) {
  let at = 0;
  while (at < words.length && /^[A-Za-z_]\w*=/.test(words[at])) at += 1;
  if (at === words.length) return null;
  const assignments = words.slice(0, at);
  if (words[at] === 'eval') return launchedRule(words.slice(at + 1), assignments);
  if (LAUNCHERS.has(programName(words[at]))) return launchedRule(words.slice(at + 1), assignments);
  return ruleAt(words, at, assignments);
}

/** git push to a remote that deploys what it receives. */
function gitPushRule(line) {
  const pushes = gitInvocations(expandPayloads(tokenize(line))).filter(({ sub }) => sub === 'push');
  const remote = (args) => args.find((a) => !a.startsWith('-')) ?? '';
  const deploys = ({ args }) => !onlyShows(args) && /^(heroku|dokku|prod|production)$/.test(remote(args));
  return pushes.some(deploys) ? 'git push to a deploy remote' : null;
}

/** What `line` deploys to production, or null. */
function deployRule(command) {
  const line = withoutHeredocText(command);
  const commands = commandsOf(line);
  if (!commands) return 'a command that cannot be read';
  for (const words of commands) {
    const rule = commandRule(words);
    if (rule) return rule;
  }
  return gitPushRule(line);
}

const approvedByUser = (env = process.env) => env.BIGPOWERS_DEPLOY_APPROVED === '1';
const APPROVAL_ROUTE = 'To approve it, the user runs the command in their own terminal, or starts this agent with '
  + 'BIGPOWERS_DEPLOY_APPROVED=1 in its environment. Do not work around this: ask the user.';
const denyReason = (rule) => `BLOCKED: production deploy (${rule}) needs the user's approval. ${APPROVAL_ROUTE}`;

/**
 * Appends one line to ~/.bigpowers/deploy-decisions.jsonl. The command is left out: deploy commands
 * carry tokens. A log that cannot be written never changes the decision.
 */
function logDecision({ rule, decision, harness, cwd }) {
  const dir = path.join(os.homedir(), '.bigpowers');
  try {
    fs.mkdirSync(dir, { recursive: true });
    const entry = { at: new Date().toISOString(), harness, decision, rule, cwd };
    fs.appendFileSync(path.join(dir, 'deploy-decisions.jsonl'), `${JSON.stringify(entry)}\n`);
  } catch { /* the decision stands without its log line */ }
}

module.exports = { deployRule, approvedByUser, denyReason, logDecision };

if (require.main === module) {
  const rule = deployRule(fs.readFileSync(0, 'utf8'));
  if (!rule) {
    process.stdout.write('allow\n');
  } else {
    const decision = approvedByUser() ? 'approved' : process.env.DEPLOY_GATE_DECISION || 'deny';
    logDecision({ rule, decision, harness: process.env.DEPLOY_GATE_HARNESS || 'unknown', cwd: process.cwd() });
    process.stdout.write(decision === 'approved' ? 'approved\n' : `deploy: ${rule}\n`);
  }
}
