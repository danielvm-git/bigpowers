// FORK-015: the machine plan. The agent writes it from the approved UX plan and the
// repo config, so the scripts never parse YAML and never decide scope themselves.
// Shape and every key: ../../REFERENCE.md § Machine plan.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

// Value order: the cheap, high-yield passes run first, so a budget cut drops the tail.
export const PASSES = ['effort', 'fuzz', 'flow', 'fault', 'volume', 'crawl', 'role', 'kbd', 'mobile', 'log',
  'odd', 'state', 'collate', 'sibling', 'slow', 'words', 'recipe'];
const COMMAND_TIMEOUT_MS = 120000;

export class PlanError extends Error {
  constructor(problem, remediation) {
    super(`${problem}\n  remediation: ${remediation}`);
    this.name = 'PlanError';
  }
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function need(cond, problem, remediation) {
  if (!cond) throw new PlanError(problem, remediation);
}

function checkEntities(entities) {
  for (const [name, e] of Object.entries(entities)) {
    need(isObj(e), `entities.${name} is ${JSON.stringify(e)}`, 'give each entity an object: {"list": "/clients", "seed": "...", "reset": "..."}');
    need(!e.seed || typeof e.seed === 'string', `entities.${name}.seed is not a command string`, 'use a shell command with {n}, {values} and {status} placeholders');
  }
}

function checkRoles(roles) {
  for (const [role, file] of Object.entries(roles)) {
    need(typeof file === 'string' && existsSync(file), `roles.${role} storage state '${file}' does not exist`, 'run the repo auth command for that role, or drop the role from the plan');
  }
}

export function checkPlan(plan) {
  need(isObj(plan), 'the machine plan is not a JSON object', 'write the plan from the template in REFERENCE.md § Machine plan');
  need(typeof plan.base === 'string' && /^https?:\/\//.test(plan.base), `base '${plan.base}' is not an http(s) URL`, 'set base to the address the app answers on, e.g. "http://localhost:3000"');
  const bad = (plan.passes ?? []).filter((p) => !PASSES.includes(p));
  need(!bad.length, `unknown passes: ${bad.join(', ')}`, `use names from: ${PASSES.join(', ')}`);
  need(plan.minutes === undefined || Number(plan.minutes) > 0, `minutes '${plan.minutes}' is not a positive number`, 'set the machine budget in minutes, e.g. 15');
  need(!plan.never || Array.isArray(plan.never), 'never is not a list', 'list the accessible names scripts MUST NOT press, e.g. ["Issue", "Send"]');
  checkEntities(plan.entities ?? {});
  checkRoles(plan.roles ?? {});
  return plan;
}

export function withDefaults(plan) {
  return { api: '/api/', locale: 'en', minutes: 15, never: [], fields: {}, entities: {}, roles: {}, siblings: {},
    recipes: [], glossary: [], routes: [], id_routes: [], passes: PASSES, ...plan };
}

export function loadPlan(file) {
  let raw;
  try { raw = JSON.parse(readFileSync(file, 'utf8')); } catch (err) {
    throw new PlanError(`cannot read machine plan ${file} (${String(err.message).split('\n')[0]})`, 'write machine-plan.json as REFERENCE.md § Machine plan shows');
  }
  return withDefaults(checkPlan(raw));
}

// Scripts NEVER press an outbound or never-trigger control (SKILL.md hard gate).
export function isNever(plan, step) {
  const name = String(step.target?.name ?? step.target?.text ?? step.target?.label ?? '').toLowerCase();
  return Boolean(name) && plan.never.some((n) => name.includes(String(n).toLowerCase()));
}

const fill = (template, vars) => template.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined ? m : String(vars[k])));

// Seed, reset, count and log commands come from the approved plan; they run on the walk host.
export function runCommand(template, vars = {}) {
  const cmd = fill(template, vars);
  try {
    return execSync(cmd, { encoding: 'utf8', timeout: COMMAND_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'pipe'], shell: '/bin/sh' });
  } catch (err) {
    const tail = String(err.stderr ?? err.message).trim().split('\n').slice(-3).join(' | ');
    throw new PlanError(`command failed: ${cmd} (${tail})`, 'run the command by hand on the walk host and fix it, or drop the pass from the plan');
  }
}
