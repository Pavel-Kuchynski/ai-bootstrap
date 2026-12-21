#!/usr/bin/env node
// Installed by ai-bootstrap with the sdlc skill. Prints where a ticket stands and its side findings,
// so the orchestrator does not read every artifact to find the current stage:
//
//   node <settings>/skills/sdlc/status.mjs [<TICKET>] [--findings]
//
// <settings> is `.agents`, `.claude` or `.github`. Without <TICKET> the ticket comes from the branch name
// (<type>/<TICKET>-<slug>). It reads .sdlc/<TICKET>/ and changes nothing.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findingItems, frontmatterStatus, readTasks, section } from '../sdlc-preflight/facts.mjs';

export const STAGES = ['read the issue', 'code discovery', 'plan', 'plan discussion', 'subtasks', 'development', 'preflight', 'review', 'commit and PR', 'post-deploy'];

const DECISION = /^(fix here|fix in the ticket|fix|issue|reject(ed)?)\b/i;
const STOP_WORDS = new Set('the and for with that this are was were not but from has have had its into only than then they them their there which when what where will would should could can may might also still each such more most other any all one two new old now per via out off use used uses using does did doing done been being because while about after before over under again same like just very'.split(' '));

function read(root, ticket, rel) {
  const file = path.join(root, '.sdlc', ticket, rel);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

function reports(root, ticket) {
  const dir = path.join(root, '.sdlc', ticket, 'verification');
  return (fs.existsSync(dir) ? fs.readdirSync(dir) : [])
    .map((f) => Number(f.match(/^final-report-(\d+)\.md$/)?.[1]))
    .filter(Boolean)
    .sort((a, b) => a - b);
}

// Every top-level item under "Side findings" in the artifacts that keep one (artifacts.md, "Side findings").
export function sideFindings(root, ticket) {
  const sources = [
    'discovery/code.md',
    ...readTasks(root, ticket).map((t) => `tasks/task${t.n}.md`),
    'verification/preflight.md',
    ...reports(root, ticket).map((n) => `verification/final-report-${n}.md`),
  ];
  return sources.flatMap((source) => {
    const text = read(root, ticket, source);
    return text ? findingItems(text).filter((item) => !/^\[info\]\s/i.test(item)).map((item) => ({ source, text: item })) : [];
  });
}

const words = (text) => new Set(text.toLowerCase().replace(/`/g, ' ').split(/[^a-z0-9_./-]+/).map((w) => w.replace(/^[./-]+|[./-]+$/g, '')).filter((w) => w.length >= 3 && !STOP_WORDS.has(w)));

// How alike two findings are: shared words, at least three and at least half of the shorter one.
function alike(a, b) {
  const shared = [...a].filter((w) => b.has(w)).length;
  return shared >= 3 && shared / Math.min(a.size, b.size) >= 0.5 ? shared / Math.min(a.size, b.size) : 0;
}

// The same finding is often restated by the preflight and the reviews. Group the repeats under the first
// statement: { source, text, also: [sources of the repeats] }. A repeat is an item that words alike; a
// wrong merge still shows every source.
export function distinctFindings(root, ticket) {
  const groups = [];
  for (const item of sideFindings(root, ticket)) {
    const w = words(item.text);
    let best = null;
    let bestScore = 0;
    for (const g of groups) {
      const score = Math.max(...g.words.map((gw) => alike(w, gw)));
      if (score > bestScore) [best, bestScore] = [g, score];
    }
    if (best) {
      best.also.push(item.source);
      best.words.push(w);
    } else {
      groups.push({ source: item.source, text: item.text, also: [], words: [w] });
    }
  }
  return groups.map(({ words: _words, ...g }) => g);
}

// Decision rows in the plan's "Process notes": `finding | fix here / issue / reject | issue #`, the decision
// in the second cell (a table header has "decision" there).
export function decisions(planText) {
  return section(planText ?? '', 'Process notes')
    .split('\n')
    .filter((l) => {
      const cells = l.split('|').map((c) => c.trim()).filter(Boolean);
      return cells.length >= 2 && DECISION.test(cells[1]);
    });
}

// Similarity is a display hint only. A decision covers a specific statement
// (or its stable ID), never another finding just because some words match.
export function unresolvedFindings(root, ticket) {
  const keys = new Set(decisions(read(root, ticket, 'plan.md')).map((line) =>
    line.replace(/^\s*(?:[-*]|\|)\s*/, '').split('|')[0].trim()));
  const pending = new Map();
  for (const item of sideFindings(root, ticket)) {
    const id = 'F-' + createHash('sha256').update(item.text).digest('hex').slice(0, 12);
    if (keys.has(id) || keys.has(item.text) || keys.has(`${item.source}: ${item.text}`)) continue;
    if (pending.has(id)) pending.get(id).also.push(item.source);
    else pending.set(id, { ...item, id, also: [] });
  }
  return [...pending.values()];
}

export function ticketStatus(root, ticket) {
  const plan = read(root, ticket, 'plan.md');
  const tasks = readTasks(root, ticket);
  const preflight = frontmatterStatus(read(root, ticket, 'verification/preflight.md') ?? '');
  const n = reports(root, ticket).at(-1);
  const review = n ? frontmatterStatus(read(root, ticket, `verification/final-report-${n}.md`)) : null;
  const postDeploy = read(root, ticket, 'verification/post-deploy.md');
  const done = [
    read(root, ticket, 'discovery/issue.md') !== null,
    read(root, ticket, 'discovery/code.md') !== null,
    plan !== null,
    frontmatterStatus(plan ?? '') === 'approved',
    tasks.length > 0,
    tasks.length > 0 && tasks.every((t) => t.status === 'done'),
    preflight === 'passed',
    review === 'passed',
  ];
  const first = done.indexOf(false);
  // Whether the PR exists is not in the artifacts: once stage 8 passes, the ticket is at 9 or, with a
  // post-deploy report, at 10.
  const stage = first >= 0 ? first + 1 : postDeploy ? 10 : 9;
  const next = tasks.find((t) => t.status !== 'done');
  return {
    ticket,
    stage,
    stageName: STAGES[stage - 1],
    tasks: { total: tasks.length, done: tasks.filter((t) => t.status === 'done').length, next: next ? { n: next.n, status: next.status } : null },
    preflight: preflight === 'missing' ? null : preflight,
    review: n ? { n, status: review } : null,
    postDeploy: postDeploy ? frontmatterStatus(postDeploy) : null,
    findings: distinctFindings(root, ticket).length,
    decisions: decisions(plan).length,
    unresolved: unresolvedFindings(root, ticket).length,
  };
}

export function renderStatus(s) {
  const parts = [`SDLC #${s.ticket}: stage ${s.stage} of 10 (${s.stageName})`];
  if (s.tasks.total) parts.push(`tasks ${s.tasks.done} of ${s.tasks.total} done${s.tasks.next ? `, next task ${s.tasks.next.n} (${s.tasks.next.status})` : ''}`);
  parts.push(`preflight ${s.preflight ?? 'not run'}`);
  parts.push(`review ${s.review ? `final-report-${s.review.n} ${s.review.status}` : 'not run'}`);
  if (s.stage === 10) parts.push(`post-deploy ${s.postDeploy}`);
  if (s.findings) parts.push(`side findings ${s.findings}, decisions recorded ${s.decisions}, unresolved statements ${s.unresolved}`);
  return `${parts.join('; ')}.`;
}

export const findingLine = (f) => `- ${f.source}${f.also.length ? ` (repeated in ${f.also.join(', ')})` : ''}: ${f.text}`;

export function renderFindings(root, ticket) {
  const items = distinctFindings(root, ticket);
  return items.length ? items.map(findingLine).join('\n') : '- none';
}

// Receives the live GitHub snapshot on stdin. Advice only: a stale artifact
// cannot authorize a write, and an absent label never needs a second removal.
export function closureStatus(root, ticket, issue) {
  if (String(issue?.number) !== String(ticket) || !['OPEN', 'CLOSED'].includes(issue?.state)
      || !Array.isArray(issue.labels)) return 'unknown';
  if (issue.state === 'OPEN') return 'open';
  if (!issue.labels.some((label) => label?.name === 'in-progress')) return 'complete';
  const source = read(root, ticket, 'discovery/issue.md') ?? '';
  const owner = source.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1].match(/^workflow_label: (added|pre-existing)\s*$/m)?.[1];
  if (owner === 'pre-existing') return 'preserve';
  return owner === 'added' ? 'check-removal-permission' : 'unknown';
}

export function branchTicket(root) {
  const branch = spawnSync('git', ['branch', '--show-current'], { cwd: root, encoding: 'utf8' }).stdout?.trim() ?? '';
  return branch.match(/^[^/]+\/(\d+)-/)?.[1] ?? null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const root = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).stdout?.trim();
  const ticket = args.find((a) => !a.startsWith('-')) ?? (root && branchTicket(root));
  if (!root || !ticket || !fs.existsSync(path.join(root, '.sdlc', ticket))) {
    console.error(`usage: node <settings>/skills/sdlc/status.mjs [<TICKET>] [--findings]${ticket ? ` (no folder .sdlc/${ticket}/)` : ''}`);
    process.exitCode = 1;
  } else if (args.includes('--closure')) {
    let issue;
    try { issue = JSON.parse(fs.readFileSync(0, 'utf8')); } catch { /* missing or failed lookup */ }
    const result = closureStatus(root, ticket, issue);
    console.log(result);
    if (result === 'unknown') process.exitCode = 1;
  } else {
    console.log(renderStatus(ticketStatus(root, ticket)));
    if (args.includes('--findings')) {
      console.log(`\nSide findings:\n${renderFindings(root, ticket)}`);
      console.log('Unresolved statements:');
      for (const f of unresolvedFindings(root, ticket)) console.log(`${f.id} ${findingLine(f)}`);
    }
  }
}
