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
const loadRepomap = (root) => loadSkillScript(root, 'sdlc-discovery/repomap.mjs');

export const TASK_HANDOFF = 'Only sdlc-stage changes task status. Record Result and Test runs, leave frontmatter unchanged and return control to sdlc-stage.';

export async function subagentStart(input, ctx) {
  const { root, ticket } = ctx;
  const type = input.agent_type;
  if (!ticket) return null;
  if (type === 'sdlc-implementer') return [
    TASK_HANDOFF,
    'Read .claude/skills/sdlc-implement/implementer.md before the first check. Use node .claude/skills/sdlc-implement/run.mjs <kind> --task <N> -- <command> from the start. For docs only, record a targeted Subset. Red and Green are for new tests.',
  ].join('\n');
  if (!['sdlc-explorer', 'sdlc-verifier', 'sdlc-reviewer'].includes(type)) return null;
  const state = readState(root, ticket);
  const report = latestReport(root, ticket)?.n ?? 0;
  state.agents[input.agent_id ?? type] = { type, started: Date.now(), report };
  writeState(root, ticket, state);
  if (type === 'sdlc-explorer') return [explorerContext(root, ticket), await repoMapContext(root)].filter(Boolean).join('\n\n');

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

// sdlc-explorer, step 3: what earlier tickets learned about the code, and which of it still holds.
async function repoMapContext(root) {
  try {
    const repomap = await loadRepomap(root);
    if (!repomap) return null;
    return [
      'Code map (.sdlc/_repo/map.md): local, kept between tickets, checked against the files as you started.',
      ...repomap.render(repomap.mapStatus(root)),
      'Take a valid area\'s entry as given and do not re-read its code; read only the exact places the plan will rely on. For a stale or unverified area, read the code, write or correct its entry in map.md, then run `node .claude/skills/sdlc-discovery/repomap.mjs stamp <area>...`. Add areas only for the code you explored for this ticket, not a survey of the repository. Format: "Code map" in artifacts.md.',
    ].join('\n');
  } catch {
    return null;
  }
}

async function reviewerContext(root, ticket, f, n, facts) {
  const files = f.ticketFiles;
  const lines = [
    `Review context for ticket ${ticket}, collected by the SDLC hook as you started. Write verification/final-report-${n}.md.`,
    'Compare the original Issue text with the plan. In Summary cite discovery/issue.md:<line> and the outcome of a counterexample checked against the changed code and tests.',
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
  const { matched, reviews } = rules.resolveRules(files, all, root);
  const text = rules.render(matched, files, reviews);
  if (text.length <= MAX_RULES_CONTEXT) {
    lines.push('', 'The output of rules.mjs for these files follows; do not run it again.', '', text);
  } else {
    lines.push('', 'Rule names per file (the texts are too long to inject; run rules.mjs as your instructions say):', rules.renderNames(all, files, root), ...reviews);
  }
  return lines.join('\n');
}

function parallelBatch(root, ticket) {
  const file = path.join(root, '.sdlc', ticket, 'tmp', 'parallel.json');
  const batch = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  return batch?.integrated ? null : batch;
}

function workerRoot(root, ticket, task) {
  return path.join(root, '.sdlc', ticket, 'tmp', 'parallel', `task${task}`);
}

// Check historical evidence, not current coverage: later tasks may have
// legitimately changed a suite's inputs since an earlier task was accepted.
export function completedProblems(facts, task, ledger) {
  const problems = facts.runEvidence(task, ledger);
  if (!Object.values(task.runs).some(Boolean)) problems.push('records no test run');
  if (!facts.hasTaskResult(task.result)) problems.push('has no Result summary');
  if (facts.writesTests(task.text) && (!task.runs.Red || !task.runs.Green)) problems.push('missing Red or Green');
  return problems.map((message) => `task ${task.n} ${message}`);
}

export async function implementerLaunchProblem(root, ticket, number) {
  if (!number) return 'Include SDLC artifact: .sdlc/<ticket>/tasks/task<N>.md in the implementer brief.';
  const facts = await loadFacts(root);
  if (!facts) return 'Cannot verify assignment without sdlc-preflight/facts.mjs.';
  const tasks = facts.readTasks(root, ticket);
  const n = Number(number);
  const task = tasks.find((t) => t.n === n);
  if (task?.status === 'done') return `Task ${n} is already done. Check its saved Result.`;
  if (task?.status !== 'in-progress') return `Set task ${n} to in-progress before delegation.`;
  const batch = parallelBatch(root, ticket);
  if (batch) {
    const worker = workerRoot(root, ticket, n);
    const marker = readArtifact(worker, ticket, 'tmp/parallel-worker.json');
    if (!batch.tasks.includes(n) || !marker || JSON.parse(marker).task !== n
        || status(readArtifact(worker, ticket, `tasks/task${n}.md`)) !== 'in-progress') {
      return `Task ${n} has no matching active parallel worktree.`;
    }
  }
  const ledger = facts.readLedger(root, ticket);
  const invalid = tasks.filter((t) => t.status === 'done').flatMap((t) => completedProblems(facts, t, ledger));
  if (invalid.length) return `Reopen invalid completed tasks for evidence repair: ${invalid.join('; ')}`;
  return null;
}

export async function subagentStop(input, ctx) {
  let { root } = ctx;
  const { ticket } = ctx;
  const type = input.agent_type;
  if (!ticket) return null;
  let task;
  let facts;
  if (type === 'sdlc-implementer') {
    facts = await loadFacts(root);
    if (!facts) return null;
    const active = facts.readTasks(root, ticket).filter((item) => item.status === 'in-progress');
    const message = input.last_assistant_message ?? input.tool_input?.message;
    const artifact = briefArtifact(message, ticket);
    if (/^SDLC artifact:/m.test(message ?? '') && !artifact) return 'SDLC hook: assignment does not match the current ticket.';
    const batch = parallelBatch(root, ticket);
    if (batch) {
      const n = batch.tasks.find((n) => artifact === `tasks/task${n}.md`);
      if (!n || !active.some((item) => item.n === n)) return `SDLC hook: include the assigned active SDLC artifact: .sdlc/${ticket}/tasks/task<N>.md line in your handoff.`;
      root = workerRoot(root, ticket, n);
      task = facts.readTasks(root, ticket).find((item) => item.n === n && item.status === 'in-progress');
    } else if (active.length > 1 || artifact) {
      task = active.find((item) => artifact === `tasks/task${item.n}.md`);
      if (!task) return `SDLC hook: include the assigned in-progress SDLC artifact: .sdlc/${ticket}/tasks/task<N>.md line in your handoff.`;
    } else {
      [task] = active;
    }
    if (!task) return 'SDLC hook: no in-progress task for this implementer. Ask the stage agent to check the assignment.';
  }
  const state = readState(root, ticket);
  const run = state.agents[input.agent_id ?? type];
  let key;
  let problems;
  if (type === 'sdlc-implementer') {
    key = `implementer:task${task.n}`;
    problems = await taskEvidenceProblems(facts, root, ticket, task);
  } else if (type === 'sdlc-verifier') {
    key = `verifier:${input.agent_id ?? 'run'}`;
    problems = await validateArtifact(root, ticket, 'preflight', run);
  } else if (type === 'sdlc-reviewer') {
    key = `reviewer:${input.agent_id ?? 'run'}`;
    problems = reviewerProblems(root, ticket, run);
  } else if (type === 'sdlc-explorer') {
    key = `explorer:${input.agent_id ?? 'run'}`;
    problems = await validateArtifact(root, ticket, 'discovery', run);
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
export async function taskEvidenceProblems(facts, root, ticket, task) {
  const problems = [];
  const hasResult = facts.hasTaskResult(task.result);
  if (!hasResult) problems.push(`the "Result" section of tasks/task${task.n}.md is empty apart from template text and test evidence; write what changed`);
  const total = Object.values(task.runs).reduce((a, b) => a + b, 0);
  if (!total) problems.push(`no run is recorded in "Test runs". Use run.mjs with --task ${task.n} for ${facts.writesTests(task.text) ? 'the required Red, Green and relevant checks' : 'the targeted Subset or applicable Lint check'}.`);
  else if (facts.writesTests(task.text) && (!task.runs.Red || !task.runs.Green)) {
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
  if (problems.length) problems.push(`Found in task ${task.n} Result: ${hasResult ? 'summary present' : 'summary missing'}; Changed files: ${task.changed?.length ?? 'section missing'}; ${formatRuns(task.runs)}`);
  return problems;
}

function formatRuns(runs) {
  return `Test runs: ${Object.entries(runs).map(([kind, count]) => `${kind} ${count}`).join(', ')}`;
}

// Only the output header identifies the task. A fix brief can also mention completed tasks.
export function briefArtifact(prompt, ticket) {
  const match = prompt?.match(/^SDLC artifact:[ \t]+\.sdlc\/(\d+)\/([^\s]+)[ \t]*$/m);
  return ticket && match?.[1] === ticket ? match[2] : null;
}

// PostToolUse runs in the foreground Agent caller. SubagentStop sends its output to the worker.
export async function subagentDigest(input, ctx) {
  const { subagent_type: type, prompt, run_in_background: background } = input.tool_input ?? {};
  const expected = {
    'sdlc-explorer': /^discovery\/code\.md$/,
    'sdlc-implementer': /^tasks\/task(\d+)\.md$/,
    'sdlc-verifier': /^verification\/preflight\.md$/,
    'sdlc-reviewer': /^verification\/final-report-\d+\.md$/,
  }[type];
  if (!(expected instanceof RegExp) || background || input.tool_response?.isError || typeof prompt !== 'string') return null;
  const ticket = ctx.ticket;
  const artifact = briefArtifact(prompt, ticket);
  if (!artifact || !expected.test(artifact)) return null;

  const label = `.sdlc/${ticket}/${artifact}`;
  const batch = type === 'sdlc-implementer' ? parallelBatch(ctx.root, ticket) : null;
  const task = batch?.tasks.find((n) => artifact === `tasks/task${n}.md`);
  const root = task ? workerRoot(ctx.root, ticket, task) : ctx.root;
  const text = readArtifact(root, ticket, artifact);
  const artifactStatus = status(text);
  if (!artifactStatus) return `SDLC result: ${label}\nStatus: ${text === null ? 'missing' : 'missing from frontmatter'}\nCheck the worker result before advancing.`;

  const facts = await loadFacts(root);
  if (!facts) return null;
  const lines = [`SDLC result: ${label}`, `Status: ${artifactStatus}`];
  if (type === 'sdlc-reviewer') {
    const comments = reviewSeverities(text);
    lines.push(`Review comments: ${['critical', 'major', 'minor'].map((level) => `${level} ${comments.filter((comment) => comment === level).length}`).join(', ')}`);
  }
  if (type === 'sdlc-explorer') {
    lines.push(`Test suites: ${facts.suitesMap(text).suites.length}`);
  } else {
    const result = type === 'sdlc-implementer' ? facts.section(text, 'Result') : '';
    const runs = facts.testRuns(result);
    if (type === 'sdlc-implementer') {
      if (!facts.hasTaskResult(result)) lines.push('Result summary: missing');
    } else {
      for (const task of facts.readTasks(ctx.root, ticket)) {
        for (const kind of facts.RUN_KINDS) runs[kind] += task.runs[kind];
      }
    }
    lines.push(formatRuns(runs));
  }
  return lines.join('\n');
}

function sectionOf(text, title) {
  return text.match(new RegExp(`^##\\s+${title}\\b[^\\n]*\\n([\\s\\S]*?)(?=^#{1,2}\\s|(?![\\s\\S]))`, 'm'))?.[1] ?? null;
}

const missingSections = (text, titles) => titles.filter((t) => sectionOf(text, t) === null);
const fresh = (root, ticket, artifact, run) => !run || fs.statSync(path.join(root, '.sdlc', ticket, artifact)).mtimeMs >= run.started - 1000;

// Read-only. Only a submission has a run start time and consumes a retry in subagentStop.
export async function validateArtifact(root, ticket, stage, run) {
  const discovery = stage === 'discovery';
  const artifact = discovery ? 'discovery/code.md' : 'verification/preflight.md';
  const file = `.sdlc/${ticket}/${artifact}`;
  const text = readArtifact(root, ticket, artifact);
  if (text === null) return [`${file} was not written. Create it from the ${stage} template.`];
  const problems = [];
  if (!fresh(root, ticket, artifact, run)) problems.push(`${file} was not rewritten in this run. Update it with the current evidence.`);
  const fm = frontmatter(text);
  const s = status(text);
  if (fm.match(/^ticket:[ \t]*(\S+)/m)?.[1] !== ticket) {
    problems.push(`${location(file, fm, /^ticket:/)} frontmatter must have \`ticket: ${ticket}\``);
  }
  const statuses = discovery ? ['done'] : ['passed', 'failed'];
  if (!statuses.includes(s)) {
    problems.push(`${location(file, fm, /^status:/)} has \`status: ${s ?? '(none)'}\`. Use ${statuses.map((value) => `\`status: ${value}\``).join(' or ')}.`);
  }
  const missing = missingSections(text, discovery ? EXPLORER_SECTIONS : PREFLIGHT_SECTIONS);
  if (missing.length) problems.push(`${file} lacks the sections ${missing.map((m) => `"${m}"`).join(', ')}. Use level-two headings such as \`## ${missing[0]}\`.`);

  const facts = await loadFacts(root);
  if (!facts) problems.push('Restore .claude/skills/sdlc-preflight/facts.mjs to validate the ticket.');
  else if (discovery) problems.push(...explorerProblems(root, file, text, facts, await loadRepomap(root)));
  else if (s === 'passed') problems.push(...verifierProblems(root, ticket, file, text, facts));
  return problems;
}

function location(file, text, pattern) {
  const line = text.split(/\r?\n/).findIndex((l) => pattern.test(l)) + 1;
  return line ? `${file}:${line}` : file;
}

// A failed verdict may have causes outside the checklist, such as an unexpected test failure.
function verifierProblems(root, ticket, file, text, facts) {
  const problems = [];
  const fix = 'Set `status: failed` in preflight.md or mark only confirmed items `[x]`.';
  for (const title of ['Tasks', 'Acceptance criteria']) {
    for (const item of facts.checklist(text, title)) {
      if (!item.done && !item.postDeploy) problems.push(`${file}:${item.line} \`status: passed\` with unchecked items in "${title}". ${fix}`);
    }
  }
  const plan = readArtifact(root, ticket, 'plan.md');
  const criteria = facts.checklist(plan ?? '', 'Acceptance criteria');
  const planFile = `.sdlc/${ticket}/plan.md`;
  if (!criteria.length) problems.push(`${planFile} has no readable acceptance checklist. Verify the plan has \`## Acceptance criteria\` and \`- [ ] <criterion>\` before reporting success.`);
  for (const item of criteria) {
    if (!item.done && !item.postDeploy) problems.push(`${planFile}:${item.line} \`status: passed\` with an unchecked pre-deploy criterion. ${fix}`);
  }
  return problems;
}

function explorerProblems(root, file, text, facts, repomap) {
  const problems = [];
  const places = facts.sectionLines(text, 'Places to change') ?? [];
  for (const row of places) {
    if (!/^\s*[-*]\s/.test(row.text) || /[\w)`]:\d+/.test(row.text)) continue;
    const description = row.text.replace(/^\s*[-*]\s*|`[^`]+`/g, '').trim();
    if (/^(create|add)\b|\b(new|missing|does not exist|absent|create file|add file)\b/i.test(description)) continue;
    const name = row.text.match(/^\s*[-*]\s*`([^`]+)`/)?.[1] ?? 'src/a.py';
    problems.push(`${file}:${row.line} "Places to change" item has no \`path:line\`. Use the actual line as in - \`${name}:12\` - update export() or mark a new file "new".`);
  }
  problems.push(...repoMapProblems(root, repomap, places));

  const example = '- unit: `pytest` - covers `src/**`';
  const invalid = [];
  const map = facts.suitesMap(text, (line, kind) => {
    const sample = kind === 'shared' ? '- Shared paths for every suite: `pyproject.toml`' : example;
    invalid.push(`${file}:${line} unreadable "Test suites" entry. Example: ${sample}`);
  });
  problems.push(...invalid);
  if (!map.suites.length && !invalid.length && !/no test suites?|test suites:\s*none/i.test(text)) {
    problems.push(`${location(file, text, /test suites/i)} has no suite line the hooks can read under "Test suites". Put \`Test suites:\` above entries like ${example} or write \`Test suites: none\` for a project without suites.`);
  }
  const findings = facts.findingItems(text).length;
  if (findings > MAX_EXPLORER_FINDINGS) problems.push(`${location(file, text, /^##\s+Side findings/i)} "Side findings" has ${findings} items; keep at most ${MAX_EXPLORER_FINDINGS}, one line each, only what you ran into while working`);
  return problems;
}

// Every existing file in "Places to change" belongs to an area of the code map, and that area is verified
// (stamped on the current content), so the next ticket can rely on it.
function repoMapProblems(root, repomap, rows) {
  if (!repomap) return [];
  try {
    const first = ({ text }) => text.match(/^\s*[-*]\s*`([^`]+)`/)?.[1]?.replace(/:\d+.*$/, '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
    const named = [...new Set(rows.map(first).filter(Boolean))];
    if (!named.length) return [];
    const tracked = new Set(repomap.repoFiles(root));
    const places = named.filter((f) => tracked.has(f));
    if (!places.length) return [];
    const st = repomap.mapStatus(root);
    if (!st.exists) return ['.sdlc/_repo/map.md does not exist: write an entry for every area you explored for this ticket (format: "Code map" in artifacts.md), then run `node .claude/skills/sdlc-discovery/repomap.mjs stamp <area>...`'];
    const problems = st.problems.map((p) => `.sdlc/_repo/map.md: ${p}`);
    const outside = places.filter((f) => !repomap.areaOf(st.areas, f).length);
    if (outside.length) problems.push(`.sdlc/_repo/map.md: ${outside.length} places to change are in no area of map.md (${outside.join(', ')}). Add an area or extend its paths, e.g. - paths: \`${outside[0]}\``);
    const open = st.areas.filter((a) => a.status !== 'valid' && places.some((f) => repomap.areaOf([a], f).length));
    if (open.length) {
      problems.push(`.sdlc/_repo/map.md: ${open.map((a) => `${a.name} (${a.status === 'stale' ? 'stale' : 'not verified'})`).join(', ')}: check the entry against the code you read, correct it if needed, then run \`node .claude/skills/sdlc-discovery/repomap.mjs stamp ${open.map((a) => a.name).join(' ')}\``);
    }
    return problems;
  } catch {
    return [];
  }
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
  const issue = readArtifact(root, ticket, 'discovery/issue.md');
  if (issue && s === 'passed' && /discovery\/issue\.md:\d+/.test(readArtifact(root, ticket, 'plan.md') ?? '')) {
    const summary = sectionOf(text, 'Summary') ?? '';
    const lines = issue.split(/\r?\n/);
    const refs = [...summary.matchAll(/discovery\/issue\.md:(\d+)/g)];
    if (!refs.some(([, line]) => lines[Number(line) - 1]?.trim())) {
      problems.push('Cite discovery/issue.md:<line> in Summary and record the counterexample and outcome.');
    }
  }
  const blocking = reviewSeverities(text).filter((level) => level !== 'minor').length;
  const open = (sectionOf(text, 'Previous comments') ?? '').split('\n').filter((l) => /^\s*[-*]\s*\[ \]/.test(l) && !/rejected/i.test(l)).length;
  if (s === 'passed' && (blocking || open)) problems.push(`\`status: passed\` with ${blocking} critical or major comments and ${open} previous comments not fixed: set changes-requested`);
  if (s === 'changes-requested' && !blocking && !open) problems.push('`status: changes-requested`, but there is no critical or major comment and every previous comment is closed: minor comments do not block, set passed');
  return problems;
}

function reviewSeverities(text) {
  return [...(sectionOf(text, 'Comments') ?? '').matchAll(/^###\s+R\d+-\d+\s+\[(critical|major|minor)\]/gim)].map((match) => match[1].toLowerCase());
}

// sdlc-preflight, step 1: an unfinished task fails preflight anyway, so the verifier is not launched for it.
export async function verifierLaunchProblems(root, ticket) {
  const facts = await loadFacts(root);
  if (!facts) return [];
  const ledger = facts.readLedger(root, ticket);
  const tasks = facts.readTasks(root, ticket).flatMap((t) => {
    if (t.status !== 'done') return [`task ${t.n} has \`status: ${t.status}\``];
    return completedProblems(facts, t, ledger);
  });
  // The suites that cover the changed files must have run on the current content, or the verifier finds it.
  try {
    const f = await facts.collect(root, ticket);
    const suites = facts.coverageGaps(f.coverage).map((c) => `suite ${facts.coverageLine(c).replace(/^- /, '')}`);
    return [...suites, ...tasks];
  } catch (error) {
    return [...tasks, `cannot check coverage: ${error.message}`];
  }
}
