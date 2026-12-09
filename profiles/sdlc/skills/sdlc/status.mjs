#!/usr/bin/env node
// Installed by ai-bootstrap with the sdlc skill. Prints where a ticket stands and its side findings,
// so the orchestrator does not read every artifact to find the current stage:
//
//   node <settings>/skills/sdlc/status.mjs [<TICKET>] [--findings]
//
// <settings> is `.claude` or `.github`. Without <TICKET> the ticket comes from the branch name
// (<type>/<TICKET>-<slug>). It reads .sdlc/<TICKET>/ and changes nothing.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { frontmatterStatus, readTasks, section } from '../sdlc-preflight/facts.mjs';

export const STAGES = ['read the issue', 'code discovery', 'plan', 'plan discussion', 'subtasks', 'development', 'preflight', 'review', 'commit and PR', 'post-deploy'];

const NONE = /^(none|n\/a|nothing|\(or "none"\))\b/i;
const DECISION = /^(fix here|fix in the ticket|fix|issue|reject(ed)?)\b/i;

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
    if (!text) return [];
    return section(text, 'Side findings')
      .split('\n')
      .map((l) => l.match(/^[-*]\s+(.+)$/)?.[1]?.trim())
      .filter((item) => item && !NONE.test(item))
      .map((text) => ({ source, text }));
  });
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
    findings: sideFindings(root, ticket).length,
    decisions: decisions(plan).length,
  };
}

export function renderStatus(s) {
  const parts = [`SDLC #${s.ticket}: stage ${s.stage} of 10 (${s.stageName})`];
  if (s.tasks.total) parts.push(`tasks ${s.tasks.done} of ${s.tasks.total} done${s.tasks.next ? `, next task ${s.tasks.next.n} (${s.tasks.next.status})` : ''}`);
  parts.push(`preflight ${s.preflight ?? 'not run'}`);
  parts.push(`review ${s.review ? `final-report-${s.review.n} ${s.review.status}` : 'not run'}`);
  if (s.stage === 10) parts.push(`post-deploy ${s.postDeploy}`);
  if (s.findings) parts.push(`side findings ${s.findings}, decisions recorded ${s.decisions}`);
  return `${parts.join('; ')}.`;
}

export function renderFindings(root, ticket) {
  const items = sideFindings(root, ticket);
  return items.length ? items.map((f) => `- ${f.source}: ${f.text}`).join('\n') : '- none';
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
  } else {
    console.log(renderStatus(ticketStatus(root, ticket)));
    if (args.includes('--findings')) console.log(`\nSide findings:\n${renderFindings(root, ticket)}`);
  }
}
