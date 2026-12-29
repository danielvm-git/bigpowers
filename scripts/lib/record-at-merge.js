// story: e96s02 e96s04
// Turns one merged pull request into ledger rows: one per story, from GitHub's own records.
// A value that cannot be measured is null, with the reason in `reasons`. Nothing is estimated.
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const PAGE = 100;
const COMMIT_API_CAP = 250; // GitHub lists at most 250 commits of a pull request.
const FAILED = new Set(['failure', 'timed_out']);
const STORY_ID = /e[0-9]+s[0-9]+/g;

function api(endpoint) {
  const out = execFileSync('gh', ['api', endpoint], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(out);
}

function pages(endpoint, key) {
  const all = [];
  const join = endpoint.includes('?') ? '&' : '?';
  for (let page = 1; ; page += 1) {
    const reply = api(`${endpoint}${join}per_page=${PAGE}&page=${page}`);
    const items = key ? reply[key] : reply;
    all.push(...items);
    if (items.length < PAGE) return all;
  }
}

/** Value of fn(), or null with the reason when GitHub cannot be asked. */
function measure(fn) {
  try {
    return { value: fn() };
  } catch (err) {
    return { value: null, reason: String(err.stderr || err.message).trim().split('\n')[0] };
  }
}

function trailerStories(message) {
  const found = message.match(/^Story:[ \t]*e[0-9]+s[0-9]+[ \t]*$/gm) || [];
  return found.map((line) => line.match(STORY_ID)[0]);
}

/** Map story id -> its commits. Trailers decide; a lone id in the branch name or title scope is the fallback. */
function commitsByStory(pr, commits) {
  const byStory = new Map();
  for (const commit of commits) {
    for (const story of new Set(trailerStories(commit.commit.message))) {
      byStory.set(story, [...(byStory.get(story) || []), commit]);
    }
  }
  if (byStory.size === 1) return new Map([[[...byStory.keys()][0], commits]]);
  if (byStory.size > 1) return byStory;
  // An id merely mentioned in a title is not the story: only `type(eNNsNN):` counts there.
  const scope = (pr.title.match(/^\w+\(([^)]*)\)/) || [])[1] || '';
  const named = new Set(`${pr.head.ref} ${scope}`.match(STORY_ID) || []);
  return named.size === 1 ? new Map([[[...named][0], commits]]) : byStory;
}

function failedRuns(repo, commits) {
  return commits.flatMap((c) =>
    pages(`repos/${repo}/commits/${c.sha}/check-runs?filter=all`, 'check_runs')
      .filter((run) => FAILED.has(run.conclusion)));
}

function countByGate(runs) {
  const gates = {};
  for (const run of runs) gates[run.name] = (gates[run.name] || 0) + 1;
  return gates;
}

/** Time of the first review by someone else, or of the first red check; null if neither happened. */
function reworkStart(repo, pr, red) {
  const reviews = pages(`repos/${repo}/pulls/${pr.number}/reviews`)
    .filter((r) => r.submitted_at && r.user.login !== pr.user.login)
    .map((r) => Date.parse(r.submitted_at));
  const times = [...reviews, ...red.map((r) => Date.parse(r.completed_at))].filter(Number.isFinite);
  return times.length ? Math.min(...times) : null;
}

function wasForcePushed(repo, pr) {
  return pages(`repos/${repo}/issues/${pr.number}/events`).some((e) => e.event === 'head_ref_force_pushed');
}

function facts(repo, pr, commits) {
  const truncated = commits.length >= COMMIT_API_CAP;
  const red = measure(() => {
    if (truncated) throw new Error(`pull request has ${COMMIT_API_CAP}+ commits`);
    return failedRuns(repo, commits);
  });
  const since = measure(() => {
    if (red.value === null) throw new Error(red.reason);
    if (wasForcePushed(repo, pr)) throw new Error('force-pushed: earlier commits are gone');
    return reworkStart(repo, pr, red.value);
  });
  return { truncated, red, since };
}

function row(repo, pr, story, commits, { truncated, red, since }) {
  const reasons = {};
  const first = Math.min(...commits.map((c) => Date.parse(c.commit.author.date)));
  const lead = Math.round((Date.parse(pr.merged_at) - first) / 60000);
  const leadKnown = !truncated && lead >= 0;
  if (!leadKnown) reasons.lead_time_minutes = truncated ? 'commit list truncated' : 'first commit is dated after the merge';
  let rework = null;
  if (since.reason) reasons.rework_commits = since.reason;
  else rework = since.value === null ? 0 : commits.filter((c) => Date.parse(c.commit.committer.date) > since.value).length;
  if (red.reason) reasons.gate_failures = red.reason;
  return {
    story, repo, pr: pr.number, merged_at: pr.merged_at,
    first_commit_at: leadKnown ? new Date(first).toISOString() : null,
    lead_time_minutes: leadKnown ? lead : null,
    commits: commits.length, rework_commits: rework,
    gate_failures: red.value === null ? null : countByGate(red.value),
    source: 'measured', reasons,
  };
}

function rowsForPr(repo, number) {
  const pr = api(`repos/${repo}/pulls/${number}`);
  if (!pr.merged_at) return [];
  const commits = pages(`repos/${repo}/pulls/${number}/commits`);
  const byStory = commitsByStory(pr, commits);
  if (byStory.size === 0) return [];
  const shared = facts(repo, pr, commits);
  return [...byStory].map(([story, own]) => row(repo, pr, story, own, shared));
}

function readLedger(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

function recentMerged(repo, count) {
  return api(`repos/${repo}/pulls?state=closed&sort=updated&direction=desc&per_page=${count}`)
    .filter((pr) => pr.merged_at).map((pr) => pr.number);
}

/** Appends the rows of every listed pull request that the ledger does not hold yet. */
function record({ repo, ledger, prs, recent }) {
  const known = new Set(readLedger(ledger).map((r) => r.pr));
  const wanted = new Set([...prs, ...(recent ? recentMerged(repo, recent) : [])]);
  let added = 0;
  for (const number of [...wanted].filter((n) => !known.has(n)).sort((a, b) => a - b)) {
    const rows = rowsForPr(repo, number);
    if (rows.length === 0) console.log(`record-at-merge: #${number} not merged or names no story; no row`);
    for (const r of rows) {
      fs.mkdirSync(path.dirname(ledger), { recursive: true });
      fs.appendFileSync(ledger, `${JSON.stringify(r)}\n`);
      console.log(`record-at-merge: #${number} ${r.story} lead=${r.lead_time_minutes} rework=${r.rework_commits}`);
      added += 1;
    }
  }
  return added;
}

function parseArgs(argv) {
  const opts = { prs: [], recent: 0, repo: process.env.GITHUB_REPOSITORY || '', ledger: '' };
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (value === undefined) throw new Error(`${flag} needs a value`);
    if (flag === '--pr' && value !== '') opts.prs.push(Number(value));
    else if (flag === '--recent') opts.recent = Number(value);
    else if (flag === '--repo') opts.repo = value;
    else if (flag === '--ledger') opts.ledger = value;
    else if (flag !== '--pr') throw new Error(`unknown flag ${flag}`);
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(opts.repo)) throw new Error('--repo owner/name is required');
  if (!opts.ledger) throw new Error('--ledger <file> is required');
  if (opts.prs.some((n) => !Number.isInteger(n) || n < 1)) throw new Error('--pr needs a pull request number');
  return opts;
}

try {
  record(parseArgs(process.argv.slice(2)));
} catch (err) {
  console.error(`record-at-merge: ${err.message}`);
  process.exit(1);
}
