// SubagentStart and SubagentStop checks: facts the explorer, the verifier and the reviewer get at start, and
// checks that send a subagent back to work while its artifact is incomplete, so the orchestrator does not have to.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frontmatter, latestReport, readArtifact, readState, status, writeState } from './ticket.mjs';

// A stop is blocked at most this often per task or subagent run; after that the orchestrator decides.
export const MAX_BLOCKS = 2;
// Rule texts above this size are not injected: the reviewer runs rules.mjs itself.
const MAX_RULES_CONTEXT = 9000;

const EXPLORER_SECTIONS = ['How the project works', 'Baseline state', 'External configuration', 'Places to change', 'Docs and conventions', 'Related code', 'Tests', 'Risks and questions', 'Side findings'];
const MAX_EXPLORER_FINDINGS = 5;
const PREFLIGHT_SECTIONS = ['Tasks', 'Acceptance criteria', 'Tests', 'Extra changes', 'Post-deploy', 'Side findings'];
const REPORT_SECTIONS = ['Comments', 'Side findings', 'Summary'];

// A script installed with an sdlc skill (facts.mjs, status.mjs); in this package the skills sit next to the hooks.
export async function loadSkillScript(root, rel) {
  const candidates = [path.join(root, '.claude', 'skills', rel), fileURLToPath(new URL(`../../skills/${rel}`, import.meta.url))];
  const script = candidates.find((f) => fs.existsSync(f));
  return script ? import(pathToFileURL(script).href) : null;
}

export const loadFacts = (root) => loadSkillScript(root, 'sdlc-preflight/facts.mjs');

export async function subagentStart(input, ctx) {
  const { root, ticket } = ctx;
  const type = input.agent_type;
  if (!ticket || !['sdlc-explorer', 'sdlc-verifier', 'sdlc-reviewer'].includes(type)) return null;
  const state = readState(root, ticket);
  const report = latestReport(root, ticket)?.n ?? 0;
  state.agents[input.agent_id ?? type] = { type, started: Date.now(), report };
  writeState(root, ticket, state);
  if (type === 'sdlc-explorer') return explorerContext(root, ticket);

  const facts = await loadFacts(root);
  if (!facts) return null;
  const f = await facts.collect(root, ticket);
  if (type === 'sdlc-verifier') {
    return [
      `Preflight fact sheet for ticket ${ticket}, collected by the SDLC hook as you started (base ${f.base}).`,
      'Use it instead of running facts.mjs; run facts.mjs yourself only if your brief names another base.',
      '',
      facts.render(f),
    ].join('\n');
  }
  return reviewerContext(root, ticket, f, report + 1, facts);
}

// sdlc-explorer, step 4: the git and line-ending facts of the baseline, so the explorer does not collect them
// with tool calls of its own.
function explorerContext(root, ticket) {
  const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' }).stdout?.trim() ?? '';
  const status = git('status', '--short').split('\n').filter(Boolean);
  const attributes = path.join(root, '.gitattributes');
  const eol = fs.existsSync(attributes) ? fs.readFileSync(attributes, 'utf8').split(/\r?\n/).filter((l) => /\b(eol|text)\b/.test(l) && !l.startsWith('#')) : [];
  const present = ['README.md', 'CLAUDE.md', 'AGENTS.md', 'CONTRIBUTING.md', 'package.json', 'pyproject.toml', 'requirements.txt', 'Makefile', 'pytest.ini', 'ruff.toml', '.github/workflows'].filter((p) => fs.existsSync(path.join(root, p)));
  return [
    `Discovery facts for ticket ${ticket}, collected by the SDLC hook as you started. Use them for "Baseline state" and do not collect them again.`,
    `- branch: \`${git('branch', '--show-current') || 'detached HEAD'}\``,
    `- \`git status --short\` before the ticket (${status.length} entries):`,
    ...(status.length ? status.slice(0, 30).map((l) => `    ${l}`) : ['    clean']),
    ...(status.length > 30 ? [`    ... and ${status.length - 30} more`] : []),
    `- core.autocrlf=${git('config', 'core.autocrlf') || 'unset'}; .gitattributes: ${eol.length ? eol.map((l) => `\`${l.trim()}\``).join(', ') : 'no eol or text rules'}`,
    `- at the repository root: ${present.join(', ') || 'none of the usual manifests or docs'}`,
    'Start from the repository map in CLAUDE.md or the README, not from a survey of the project. Work from the paths and questions in your brief, read in parallel, and use Grep with limits and partial Reads. About 25 tool calls should be enough; say why if you need more.',
  ].join('\n');
}

async function reviewerContext(root, ticket, f, n, facts) {
  const files = f.ticketFiles;
  const lines = [
    `Review context for ticket ${ticket}, collected by the SDLC hook as you started. Write verification/final-report-${n}.md.`,
    `Changed files against ${f.base} (${f.preExisting.length} files from "Baseline state" left out):`,
    ...(files.length ? files.map((file) => `- \`${file}\``) : ['- none']),
  ];
  if (f.coverage?.length) {
    lines.push('', 'Suite runs recorded by run.mjs for these files. Do not run a suite that is ok again: the recorded run is on the current content. Run only what is NO RUN or STALE, and say so in the report.', ...f.coverage.map(facts.coverageLine));
  }
  const rulesPath = path.join(root, '.ai-bootstrap', 'rules.mjs');
  if (!files.length || !fs.existsSync(rulesPath)) return lines.join('\n');
  const rules = await import(pathToFileURL(rulesPath).href);
  const all = rules.loadRules();
  const matched = rules.matchRules(files.map((file) => path.join(root, file)), all, root);
  const text = matched.length ? rules.render(matched, files) : 'No file-specific rules apply to these files.';
  if (text.length <= MAX_RULES_CONTEXT) {
    lines.push('', 'The output of rules.mjs for these files follows; do not run it again.', '', text);
  } else {
    lines.push('', 'Rule names per file (the texts are too long to inject; run rules.mjs as your instructions say):', rules.renderNames(all, files, root));
  }
  return lines.join('\n');
}

export async function subagentStop(input, ctx) {
  const { root, ticket } = ctx;
  const type = input.agent_type;
  if (!ticket) return null;
  const state = readState(root, ticket);
  const run = state.agents[input.agent_id ?? type];
  let key;
  let problems;
  if (type === 'sdlc-implementer') {
    const facts = await loadFacts(root);
    const task = facts?.readTasks(root, ticket).find((t) => t.status === 'in-progress');
    if (!task) return null;
    key = `implementer:task${task.n}`;
    problems = await implementerProblems(facts, root, ticket, task);
  } else if (type === 'sdlc-verifier') {
    key = `verifier:${input.agent_id ?? 'run'}`;
    problems = verifierProblems(root, ticket, run);
  } else if (type === 'sdlc-reviewer') {
    key = `reviewer:${input.agent_id ?? 'run'}`;
    problems = reviewerProblems(root, ticket, run);
  } else if (type === 'sdlc-explorer') {
    key = `explorer:${input.agent_id ?? 'run'}`;
    problems = explorerProblems(root, ticket, run, await loadFacts(root));
  } else {
    return null;
  }
  if (!problems.length || (state.blocks[key] ?? 0) >= MAX_BLOCKS) return null;
  state.blocks[key] = (state.blocks[key] ?? 0) + 1;
  // The block message goes to the subagent only; keep the reasons so a block can be explained afterwards.
  state.reasons = { ...state.reasons, [key]: problems };
  writeState(root, ticket, state);
  return [`SDLC hook: your work is not finished yet (check ${state.blocks[key]} of ${MAX_BLOCKS}):`, ...problems.map((p) => `- ${p}`), 'Fix these, then finish.'].join('\n');
}

// sdlc-implementer, step 6, and sdlc-verifier, step 6: the runs and the rules record of the task.
async function implementerProblems(facts, root, ticket, task) {
  const problems = [];
  const result = task.result.replace(/Filled in during execution[^\n]*/gi, '').trim();
  if (!result) problems.push(`the "Result" section of tasks/task${task.n}.md is empty`);
  const total = Object.values(task.runs).reduce((a, b) => a + b, 0);
  if (!total) problems.push('no run is recorded in "Test runs" (`- Red: <command> - <outcome>`, then Green, Subset, Lint). Record only runs you did: run a missing one now');
  else if (writesTests(task.text) && (!task.runs.Red || !task.runs.Green)) {
    problems.push(`the task adds a test, but "Test runs" has no ${!task.runs.Red ? 'Red' : 'Green'} run. Record only runs you did: run it now`);
  }
  const f = await facts.collect(root, ticket);
  const evidence = f.tasks.find((t) => t.n === task.n)?.evidence ?? [];
  if (evidence.length) {
    problems.push(`"Test runs" claims runs the ledger does not have (${evidence.join('; ')}). Run each through \`node <settings>/skills/sdlc-implement/run.mjs <Red|Green|Subset|Lint> -- <command>\` and record the line it prints`);
  }
  if (task.changed?.length && f.map.suites.length) {
    const open = facts.coverageGaps(facts.suiteCoverage(root, f.map, task.changed, f.changed, f.entries));
    if (open.length) {
      problems.push(`the files you changed are covered by suites with no fresh run on the current content (the "Test suites" map in discovery/code.md; a shared path needs every suite). Run each through \`run.mjs Subset --suite <name> -- <command>\` (Lint for a linter) and record the line it prints:\n${open.map((c) => `  ${facts.coverageLine(c)}`).join('\n')}`);
    }
  }
  const gaps = (f.gaps ?? []).filter((g) => g.task === task.n || g.task === null);
  if (gaps.length) {
    problems.push(`"Rules applied" does not match \`rules.mjs --names\` (copy its output for every file you changed):\n${gaps.map((g) => `  ${facts.gapLine(g)}`).join('\n')}`);
  }
  return problems;
}

function writesTests(taskText) {
  const tests = taskText.match(/^##\s+Tests\b[^\n]*\n([\s\S]*?)(?=^#{1,2}\s|(?![\s\S]))/m)?.[1] ?? '';
  const body = tests.replace(/^\s*[-*]\s*/gm, '').trim();
  return Boolean(body) && !/^(none|n\/a|not applicable|no tests?)\b/i.test(body);
}

function sectionOf(text, title) {
  return text.match(new RegExp(`^##\\s+${title}\\b[^\\n]*\\n([\\s\\S]*?)(?=^#{1,2}\\s|(?![\\s\\S]))`, 'm'))?.[1] ?? null;
}

const missingSections = (text, titles) => titles.filter((t) => sectionOf(text, t) === null);
const fresh = (root, ticket, artifact, run) => !run || fs.statSync(path.join(root, '.sdlc', ticket, artifact)).mtimeMs >= run.started - 1000;

// sdlc-verifier, steps 9-10.
function verifierProblems(root, ticket, run) {
  const text = readArtifact(root, ticket, 'verification/preflight.md');
  if (text === null) return ['verification/preflight.md was not written'];
  if (!fresh(root, ticket, 'verification/preflight.md', run)) return ['verification/preflight.md was not rewritten in this run'];
  const problems = [];
  const s = status(text);
  if (!['passed', 'failed'].includes(s)) problems.push(`preflight.md has \`status: ${s ?? '(none)'}\`; it must be passed or failed`);
  if (frontmatter(text).match(/^ticket:\s*(\S+)/m)?.[1] !== ticket) problems.push(`preflight.md frontmatter must have \`ticket: ${ticket}\``);
  const missing = missingSections(text, PREFLIGHT_SECTIONS);
  if (missing.length) problems.push(`preflight.md lacks the sections ${missing.map((m) => `"${m}"`).join(', ')}`);
  if (s === 'passed') {
    const open = ['Tasks', 'Acceptance criteria'].filter((t) => /^\s*[-*]\s*\[ \]/m.test(sectionOf(text, t) ?? ''));
    if (open.length) problems.push(`\`status: passed\` with unchecked items in ${open.map((o) => `"${o}"`).join(' and ')}: set failed, or check what is confirmed`);
    const plan = readArtifact(root, ticket, 'plan.md') ?? '';
    const unticked = (sectionOf(plan, 'Acceptance criteria') ?? '').split('\n').filter((l) => /^\s*[-*]\s*\[ \]/.test(l) && !/\(post-deploy/i.test(l));
    if (unticked.length) problems.push(`\`status: passed\`, but plan.md still has ${unticked.length} unchecked pre-deploy criteria: tick the confirmed ones (step 10)`);
  }
  return problems;
}

// sdlc-explorer, step 6: the sections of code.md, a line for every place to change, a suites map the hooks can
// read and a short list of side findings.
function explorerProblems(root, ticket, run, facts) {
  const text = readArtifact(root, ticket, 'discovery/code.md');
  if (text === null) return ['discovery/code.md was not written'];
  if (!fresh(root, ticket, 'discovery/code.md', run)) return ['discovery/code.md was not rewritten in this run'];
  const problems = [];
  if (frontmatter(text).match(/^ticket:\s*(\S+)/m)?.[1] !== ticket || !status(text)) problems.push(`code.md needs the frontmatter \`ticket: ${ticket}\` and \`status: done\``);
  const missing = missingSections(text, EXPLORER_SECTIONS);
  if (missing.length) problems.push(`code.md lacks the sections ${missing.map((m) => `"${m}"`).join(', ')}`);
  const unlocated = (sectionOf(text, 'Places to change') ?? '').split('\n').filter((l) => /^\s*[-*]\s/.test(l) && !/[\w)`]:\d+/.test(l) && !/\b(new|create|add|missing|does not exist|absent)\b/i.test(l));
  if (unlocated.length) problems.push(`${unlocated.length} "Places to change" items have no \`path:line\` (a file to create says "new"): ${unlocated.slice(0, 3).map((l) => l.trim().slice(0, 60)).join(' | ')}`);
  if (!facts) return problems;
  if (!facts.suitesMap(text).suites.length && !/no test suites?|test suites:\s*none/i.test(text)) {
    problems.push('no suite line the hooks can read under "Test suites": write one line per suite, `- <suite>: <command> - covers `<path or glob>``, one per independent module, then `- Shared paths for every suite: `<path>``');
  }
  const findings = facts.findingItems(text).length;
  if (findings > MAX_EXPLORER_FINDINGS) problems.push(`"Side findings" has ${findings} items; keep at most ${MAX_EXPLORER_FINDINGS}, one line each, only what you ran into while working`);
  return problems;
}

// sdlc-reviewer, steps 4-5.
function reviewerProblems(root, ticket, run) {
  const n = (run?.report ?? (latestReport(root, ticket)?.n ?? 1) - 1) + 1;
  const artifact = `verification/final-report-${n}.md`;
  const text = readArtifact(root, ticket, artifact);
  if (text === null) return [`${artifact} was not written (the latest report was ${n - 1 || 'none'} when you started)`];
  const problems = [];
  const fm = frontmatter(text);
  const s = status(text);
  if (!['passed', 'changes-requested'].includes(s)) problems.push(`${artifact} has \`status: ${s ?? '(none)'}\`; it must be passed or changes-requested`);
  if (fm.match(/^ticket:\s*(\S+)/m)?.[1] !== ticket || fm.match(/^report:\s*(\S+)/m)?.[1] !== String(n)) problems.push(`the frontmatter must have \`ticket: ${ticket}\` and \`report: ${n}\``);
  const missing = missingSections(text, n > 1 ? ['Previous comments', ...REPORT_SECTIONS] : REPORT_SECTIONS);
  if (missing.length) problems.push(`${artifact} lacks the sections ${missing.map((m) => `"${m}"`).join(', ')}`);
  const blocking = (sectionOf(text, 'Comments') ?? '').match(/^###\s+R\d+-\d+\s+\[(critical|major)\]/gim)?.length ?? 0;
  const open = (sectionOf(text, 'Previous comments') ?? '').split('\n').filter((l) => /^\s*[-*]\s*\[ \]/.test(l) && !/rejected/i.test(l)).length;
  if (s === 'passed' && (blocking || open)) problems.push(`\`status: passed\` with ${blocking} critical or major comments and ${open} previous comments not fixed: set changes-requested`);
  if (s === 'changes-requested' && !blocking && !open) problems.push('`status: changes-requested`, but there is no critical or major comment and every previous comment is closed: minor comments do not block, set passed');
  return problems;
}

// sdlc-preflight, step 1: an unfinished task fails preflight anyway, so the verifier is not launched for it.
export async function verifierLaunchProblems(root, ticket) {
  const facts = await loadFacts(root);
  if (!facts) return [];
  const tasks = facts.readTasks(root, ticket).flatMap((t) => {
    if (t.status !== 'done') return [`task ${t.n} has \`status: ${t.status}\``];
    if (!Object.values(t.runs).some(Boolean)) return [`task ${t.n} records no test run`];
    return [];
  });
  if (tasks.length) return tasks;
  // The suites that cover the changed files must have run on the current content, or the verifier finds it.
  const f = await facts.collect(root, ticket).catch(() => null);
  return facts.coverageGaps(f?.coverage).map((c) => `suite ${facts.coverageLine(c).replace(/^- /, '')}`);
}
