// PreToolUse checks of the SDLC pipeline. Each returns a list of { decision: 'deny' | 'ask', reason };
// an empty list lets the tool call through. The text rules they enforce are in the sdlc skills.
import fs from 'node:fs';
import path from 'node:path';
import { TASK_HANDOFF, briefArtifact, completedProblems, implementerLaunchProblem, loadFacts, loadSkillScript, subagentStop, taskEvidenceProblems, verifierLaunchProblems } from './subagents.mjs';
import { commands, ghCall, gitCall, hasFlag, optionValues, program } from './shell.mjs';
import { BRANCH_TICKET, artifactOf, contentAfter, frontmatter, latestReport, readArtifact, relative, status } from './ticket.mjs';

const MAIN = 'main';
const TASK_FILE = /^tasks\/task(\d+)\.md$/;
const isSdlc = (agent) => typeof agent === 'string' && agent.startsWith('sdlc-');
const role = (agent) => (agent === 'sdlc-stage' ? MAIN : isSdlc(agent) ? agent : MAIN);

const CHANGE_DIR = new Set(['cd', 'chdir', 'pushd', 'set-location', 'sl']);

// Specialists never change git state (artifacts.md, "Shared specialist rules").
const GIT_STATE = new Set(['checkout', 'switch', 'reset', 'stash', 'commit', 'rebase', 'merge', 'push', 'pull', 'cherry-pick', 'revert', 'am']);
const READ_ONLY_STASH = new Set(['list', 'show']);

// Who may write which artifact of .sdlc/<TICKET>/ (artifacts.md, "Who works with which artifacts").
const OWNERS = [
  [/^discovery\/code\.md$/, ['sdlc-explorer']],
  [/^discovery\/issue\.md$/, [MAIN]],
  [/^plan\.md$/, [MAIN, 'sdlc-verifier']],
  [TASK_FILE, [MAIN, 'sdlc-implementer']],
  [/^verification\/preflight\.md$/, ['sdlc-verifier']],
  [/^verification\/final-report-\d+\.md$/, ['sdlc-reviewer', MAIN]],
  [/^verification\/post-deploy\.md$/, [MAIN]],
  // run.mjs records these entries. parallel.mjs imports them during integration.
  [/^ledger\.jsonl$/, []],
];

// The code map in .sdlc/_repo/ (artifacts.md, "Code map"): the explorer writes the entries, only repomap.mjs writes the stamps.
const REPO_OWNERS = [
  [/^map\.md$/, ['sdlc-explorer']],
  [/^stamps\.json$/, []],
];

// Agents that change no code: they write only their artifact (the verifier may also create temporary files).
const NO_CODE = new Set(['sdlc-explorer', 'sdlc-reviewer', 'sdlc-verifier']);

// Text that must not reach a public commit, PR or issue (artifacts.md, "Public repository").
const EXPOSURE = [
  ['a 12-digit account ID', /(?<![\w-])\d{12}(?![\w-])/],
  ['an AWS ARN', /\barn:aws[\w-]*:/],
  ['a private IP address', /\b(?:10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}\b/],
  ['an AWS access key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['a GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,})/],
  ['a Slack token', /\bxox[abprs]-[\w-]{10,}/],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

const override = (check) => `For a deliberate exception, the developer can start Claude Code with SDLC_HOOKS_SKIP=${check} (this check only) or SDLC_HOOKS=off (all hooks).`;
const deny = (check, reason) => ({ check, decision: 'deny', reason: `SDLC hook: ${reason} ${override(check)}` });
const ask = (check, reason) => ({ check, decision: 'ask', reason: `SDLC hook: ${reason}` });
// Lets the call through and adds a reminder to the agent's context.
const note = (check, reason) => ({ check, decision: 'note', reason: `SDLC hook: ${reason}` });

export async function preToolUse(input, ctx) {
  const tool = input.tool_name;
  const toolInput = input.tool_input ?? {};
  if (tool === 'Bash' || tool === 'PowerShell') return shellChecks(String(toolInput.command ?? ''), ctx);
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) return fileChecks(tool, toolInput, ctx);
  if (tool === 'Agent' || tool === 'Task') return agentChecks(toolInput, ctx);
  if (tool === 'SubagentHandback' && isSdlc(ctx.agent)) {
    const problem = await subagentStop(input, ctx);
    if (problem) return [deny(`${ctx.agent}-stop`, problem)];
  }
  return [];
}

async function shellChecks(line, ctx) {
  const found = [];
  // File edits have a before/after check. Catch common shell rewrites too,
  // then recheck saved evidence at delegation boundaries regardless of tool.
  for (const tokens of commands(line)) {
    const tool = program(tokens);
    if (ctx.ticket && tokens.some((arg) => /\btasks[\\/]task\d+\.md$/i.test(arg))
        && ((tool === 'sed' && tokens.some((arg) => /^-(?:\w*i|-in-place)/.test(arg)))
          || ['set-content', 'add-content', 'out-file', 'tee', 'tee-object'].includes(tool)
          || />{1,2}\s*\S*tasks[\\/]task\d+\.md\b/i.test(tokens.join(' ')))) {
      found.push(deny('task-frontmatter', 'Use Edit to update a task file. ' + TASK_HANDOFF));
    }
    // sdlc skill, step 7: the shell keeps its folder between calls, so a `cd` moves every later command.
    if (ctx.root && !isSdlc(ctx.agent) && CHANGE_DIR.has(program(tokens))) {
      found.push(note('change-dir', 'do not change the working directory with `cd`: the shell keeps it for every later command. Use absolute paths or the tool\'s own path argument; a subshell `(cd dir && command)` is fine.'));
      continue;
    }
    const git = gitCall(tokens);
    const gh = ghCall(tokens);
    if (git && isSdlc(ctx.agent) && ctx.agent !== 'sdlc-stage' && GIT_STATE.has(git.sub) && !(git.sub === 'stash' && READ_ONLY_STASH.has(git.args[0]))) {
      found.push(deny('git-state', `\`git ${git.sub}\` changes git state, and ${ctx.agent} must not do that. If the working copy is not on the ticket branch, stop and report it to the orchestrator.`));
      continue;
    }
    const ships = (git && (git.sub === 'commit' || git.sub === 'push')) || (gh && gh.group === 'pr' && gh.action === 'create');
    const stages = git && (git.sub === 'add' || (git.sub === 'commit' && hasFlag(git.args, 'a', '--all')));
    const publishes = (git && git.sub === 'commit') || (gh && ['pr', 'issue'].includes(gh.group) && ['create', 'edit', 'comment'].includes(gh.action));
    const closes = gh && gh.group === 'issue' && gh.action === 'close';
    if (!ships && !stages && !publishes && !closes) continue;
    if (ships && ctx.agent === 'sdlc-stage' && !ctx.ticket) {
      found.push(deny('ship-branch', 'shipping requires the ticket branch and its .sdlc ticket artifacts. Check the branch before publishing.'));
      continue;
    }
    // Stage 10 can open a follow-up for a criterion left unchecked in its report.
    if (isSdlc(ctx.agent)) {
      const followUp = gh?.group === 'issue' && gh.action === 'create' && ctx.agent === 'sdlc-stage'
        && ctx.ticket && readArtifact(ctx.root, ctx.ticket, 'verification/post-deploy.md');
      if (ships || stages || (gh?.group === 'issue' && ['create', 'comment'].includes(gh.action) && !followUp)) {
        found.push(deny('ship-executor', 'only the main session can publish at stage 9. Return to the main session for direct developer approval.'));
        continue;
      }
    }
    if (!ctx.root || !ctx.ticket) continue;
    if (ships) found.push(...shipGate(ctx), shipConfirmation(git, gh, ctx.ticket));
    if (git?.sub === 'commit') found.push(...(await findingsGate(ctx)));
    if (stages) found.push(...stagingGate(git, ctx));
    if (publishes) found.push(...exposureScan(line, git ? optionValues(git.args, ['-F', '--file']) : optionValues(gh.args, ['-F', '--body-file']), ctx));
    if (closes && !/--remove-label\s+["']?in-progress/.test(line)) {
      found.push(note('close-label', `after closing, check status.mjs --closure (sdlc-postdeploy, step 6). Only for an authorized workflow-owned label: \`gh issue edit ${gh.args.find((a) => /^\d+$/.test(a)) ?? ctx.ticket} --remove-label in-progress\`.`));
    }
  }
  return found;
}

// sdlc skill, step 13: every side finding has a decision in "Process notes" before the commit.
async function findingsGate({ root, ticket }) {
  const status = await loadSkillScript(root, 'sdlc/status.mjs');
  if (!status) return [];
  const findings = status.unresolvedFindings(root, ticket);
  const decided = status.decisions(readArtifact(root, ticket, 'plan.md')).length;
  if (!findings.length) return [];
  const list = findings.slice(0, 10).map((f) => status.findingLine({ ...f, text: f.text.slice(0, 160) }));
  return [
    deny('side-findings',
      `ticket ${ticket} has ${findings.length} distinct side findings (repeats are grouped) but ${decided} decision rows in the "Process notes" of plan.md. Show the findings to the developer, record each decision as \`finding | fix here / issue / reject | issue #\`, then commit:\n${list.join('\n')}${findings.length > 10 ? `\n- ... and ${findings.length - 10} more` : ''}\n`,
    ),
  ];
}

// sdlc-ship, step 1: no commit, push or PR before preflight and the latest review have passed.
function shipGate({ root, ticket }) {
  const preflight = status(readArtifact(root, ticket, 'verification/preflight.md'));
  const review = latestReport(root, ticket);
  const missing = [
    preflight !== 'passed' && `verification/preflight.md is ${preflight ?? 'missing'}`,
    review?.status !== 'passed' && (review ? `verification/final-report-${review.n}.md is ${review.status ?? 'without a status'}` : 'there is no review report'),
  ].filter(Boolean);
  return missing.length ? [deny('ship-gate', `ticket ${ticket} is not ready to ship: ${missing.join('; ')}. Finish stages 7 and 8 first.`)] : [];
}

// Platform permissions still apply after direct approval in the main session.
function shipConfirmation(git, gh, ticket) {
  const what = git ? `\`git ${git.sub}\`` : '`gh pr create`';
  return ask('ship-confirmation', `${what} for ticket ${ticket}. Allow only if you have seen the summary (changed files, test results, review report, commit and PR texts) and want it published.`);
}

// Stage only the files the tasks changed, never .sdlc/.
function stagingGate(git, { root, cwd }) {
  if (git.sub === 'commit') return [deny('staging', '`git commit -a` stages every tracked change. Stage the files the tasks changed with `git add <files>`, then commit.')];
  const paths = git.args.filter((a) => !a.startsWith('-'));
  const all = hasFlag(git.args, 'A', '--all') || hasFlag(git.args, 'u', '--update') || paths.some((p) => ['.', '*', ':/', './'].includes(p));
  if (all) return [deny('staging', '`git add` with -A, -u, `.` or `*` stages unrelated files. Name the files the tasks changed: `git add <files>`.')];
  const sdlc = paths.filter((p) => relative(root, cwd, p)?.match(/^\.sdlc(\/|$)/));
  return sdlc.length ? [deny('staging', `\`${sdlc.join(' ')}\` is under .sdlc/, which is never committed unless the developer asked for it.`)] : [];
}

// The commit, PR and issue texts are public.
function exposureScan(line, files, { cwd }) {
  const texts = [line, ...files.map((f) => (fs.existsSync(path.resolve(cwd, f)) ? fs.readFileSync(path.resolve(cwd, f), 'utf8') : ''))];
  const hits = EXPOSURE.filter(([, re]) => texts.some((t) => re.test(t))).map(([what]) => what);
  return hits.length ? [ask('exposure', `the text may contain ${hits.join(', ')}. Commits, PRs and issues may be public; check it against "Public repository" in artifacts.md before confirming.`)] : [];
}

function fileChecks(tool, toolInput, ctx) {
  const file = toolInput.file_path ?? toolInput.notebook_path;
  if (!ctx.root || typeof file !== 'string') return [];
  const abs = path.resolve(ctx.cwd, file);
  const rel = relative(ctx.root, ctx.cwd, file);
  const art = artifactOf(rel);
  const who = role(ctx.agent);

  const repoFile = rel?.match(/^\.sdlc\/_repo\/(.+)$/)?.[1];
  if (repoFile) return repoChecks(repoFile, who);
  if (!art) {
    if (!NO_CODE.has(who) || rel?.startsWith('.sdlc/')) return [];
    if (who === 'sdlc-verifier' && !fs.existsSync(abs)) return [];
    return [deny('no-code', `${who} does not change code or docs; it writes only its own artifact in .sdlc/. \`${rel ?? file}\` is outside it.`)];
  }

  const { ticket, artifact } = art;
  if (artifact.startsWith('tmp/')) return [];
  const before = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;

  const task = artifact.match(TASK_FILE);
  if (task && before === null) {
    const plan = status(readArtifact(ctx.root, ticket, 'plan.md'));
    if (plan !== 'approved') return [deny('tasks-before-approval', `tasks are created only after the plan is approved; .sdlc/${ticket}/plan.md is ${plan ?? 'missing'}.`)];
  }

  const owners = OWNERS.find(([re]) => re.test(artifact))?.[1];
  if (!owners) return [];
  if (!owners.length) return [deny('ledger', `\`${artifact}\` is the record of real test runs, written only by sdlc-implement/run.mjs and the parallel integration helper. Run the command through run.mjs instead.`)];
  if (!owners.includes(who)) {
    if (task) return [deny('ownership', 'Only sdlc-stage and sdlc-implementer write task files. Only sdlc-stage changes task status.')];
    const by = owners.map((o) => (o === MAIN ? 'the orchestrator' : o)).join(' or ');
    return [deny('ownership', `\`${artifact}\` is written only by ${by} (artifacts.md, "Who works with which artifacts"). If its content is wrong, launch its owner again.`)];
  }

  // sdlc-plan-review, step 6: only the developer approves the plan, so the permission prompt asks them.
  if (artifact === 'plan.md' && status(before) !== 'approved' && status(contentAfter(tool, toolInput, before)) === 'approved') {
    return [ask('plan-approval', `approve the plan of ticket ${ticket}? This sets \`status: approved\` in .sdlc/${ticket}/plan.md. Allow only if you have seen the final plan and want work to start.`)];
  }
  if (who === 'sdlc-verifier' && artifact === 'plan.md') return checkboxesOnly(before, contentAfter(tool, toolInput, before));
  if (task) return taskChecks(ctx, ticket, Number(task[1]), before, contentAfter(tool, toolInput, before));
  if (who === MAIN && artifact.startsWith('verification/final-report-')) return rejectedMarksOnly(tool, toolInput);
  return [];
}

// The stage shares MAIN's general permissions, but owns task transitions itself.
async function taskChecks({ agent, root }, ticket, n, before, after) {
  if (agent === 'sdlc-implementer' && (before === null || frontmatter(before) !== frontmatter(after))) {
    return [deny('task-frontmatter', TASK_HANDOFF)];
  }
  const from = status(before);
  const to = status(after);
  if (before === null && to === 'todo') return [];
  if (from === to) return [];
  if (agent !== 'sdlc-stage') return [deny('task-frontmatter', 'Only sdlc-stage changes task status.')];
  if (from === 'done') {
    if (to === 'in-progress' && before.replace(/^status:[ \t]*done/m, 'status: in-progress') === after) {
      const facts = await loadFacts(root);
      const task = facts?.readTasks(root, ticket).find((t) => t.n === n);
      if (task && completedProblems(facts, task, facts.readLedger(root, ticket)).length) return [];
    }
    return [deny('task-frontmatter', `Task ${n} is already done. Continue with the next task or create a new fix task.`)];
  }
  if (from === 'todo' && to === 'in-progress') return [];
  if (from !== 'in-progress' || to !== 'done') return [deny('task-frontmatter', 'Create tasks as todo, then move them to in-progress before marking them done.')];

  // Check the saved evidence without consuming an implementer stop retry.
  if (before.replace(/^status:[ \t]*in-progress/m, 'status: done') !== after) {
    return [deny('task-frontmatter', 'Change only the status line after checking the saved Result.')];
  }
  const facts = await loadFacts(root);
  const task = facts?.readTasks(root, ticket).find((t) => t.n === n);
  if (!task) return [deny('task-evidence', `Could not read task ${n} with sdlc-preflight/facts.mjs.`)];
  const problems = await taskEvidenceProblems(facts, root, ticket, task);
  return problems.length ? [deny('task-evidence', `Keep task ${n} in progress. Delegate these gaps to sdlc-implementer:\n${problems.join('\n')}`)] : [];
}

function repoChecks(file, who) {
  const owners = REPO_OWNERS.find(([re]) => re.test(file))?.[1];
  if (!owners) return [];
  if (!owners.length) return [deny('repo-stamps', `\`_repo/${file}\` records the files each area of the code map was verified against and is written only by repomap.mjs. Check the entry against the code, then run \`node .claude/skills/sdlc-discovery/repomap.mjs stamp <area>\`.`)];
  if (!owners.includes(who)) return [deny('ownership', `\`_repo/${file}\` is written only by ${owners.join(' or ')} (artifacts.md, "Code map"). If its content is wrong, launch the explorer again.`)];
  return [];
}

// The verifier ticks the pre-deploy criteria and changes no other text (sdlc-verifier, step 10).
function checkboxesOnly(before, after) {
  const plain = (t) => (t ?? '').replace(/\r\n/g, '\n').replace(/\[[ xX]\]/g, '[ ]');
  if (plain(before) !== plain(after)) return [deny('verifier-checkboxes', 'the verifier changes only acceptance-criteria checkboxes in plan.md (`[ ]` and `[x]`), never other text.')];
  const a = (before ?? '').split(/\r?\n/);
  const b = (after ?? '').split(/\r?\n/);
  if (a.some((line, i) => line !== b[i] && /post-deploy/i.test(line))) return [deny('verifier-checkboxes', 'post-deploy criteria are ticked by sdlc-postdeploy, not by the verifier.')];
  return [];
}

// The orchestrator only adds "rejected: <reason>" marks to a review report (sdlc-review, step 4).
function rejectedMarksOnly(tool, toolInput) {
  const edits = tool === 'MultiEdit' ? (toolInput.edits ?? []) : tool === 'Edit' ? [toolInput] : null;
  const added = (e) => {
    const at = e.new_string.indexOf(e.old_string);
    return at < 0 ? null : e.new_string.slice(0, at) + e.new_string.slice(at + e.old_string.length);
  };
  const ok = edits?.every((e) => typeof e.new_string === 'string' && typeof e.old_string === 'string' && /rejected/i.test(added(e) ?? ''));
  return ok ? [] : [deny('review-report', 'a review report is written by sdlc-reviewer; the orchestrator only adds "rejected: <reason>" marks to it. If the report is wrong, launch the reviewer again.')];
}

async function agentChecks(toolInput, ctx) {
  const type = toolInput.subagent_type;
  if (!isSdlc(type)) return [];
  const found = [];
  if (toolInput.model) found.push(deny('model-override', `do not override the model of ${type}: the \`model\` in its agent file decides. Launch it again without \`model\`.`));
  if (/^SDLC skill:[ \t]+sdlc-ship[ \t]*$/m.test(toolInput.prompt ?? '')) {
    found.push(deny('ship-executor', 'run sdlc-ship directly in the main session so the executor receives developer approval first-hand.'));
  }
  if (!ctx.root || type === 'sdlc-stage') return found;
  const branchTicket = ctx.branch.match(BRANCH_TICKET)?.[1];
  const named = [...String(toolInput.prompt ?? '').matchAll(/\.sdlc[\\/]+(\d+)/g)].map((m) => m[1]);
  if (!branchTicket) found.push(deny('branch', `the working copy is on \`${ctx.branch || 'a detached HEAD'}\`, not on a ticket branch (<type>/<TICKET>-<slug>). Subagents on the wrong branch work for nothing: find out why the branch changed (\`git reflog\`) before launching ${type}.`));
  else if (named.length && !named.includes(branchTicket)) found.push(deny('branch', `the brief is for ticket ${[...new Set(named)].join(', ')}, but the branch \`${ctx.branch}\` is ticket ${branchTicket}. Switch to the ticket branch first.`));
  else if (!fs.existsSync(path.join(ctx.root, '.sdlc', branchTicket))) found.push(deny('branch', `the branch \`${ctx.branch}\` is ticket ${branchTicket}, but .sdlc/${branchTicket}/ does not exist.`));
  else if (type === 'sdlc-implementer') {
    const artifact = briefArtifact(toolInput.prompt, branchTicket);
    const problem = await implementerLaunchProblem(ctx.root, branchTicket, artifact?.match(TASK_FILE)?.[1]);
    if (problem) found.push(deny('implementer-launch', problem));
  } else if (type === 'sdlc-verifier') {
    const unfinished = await verifierLaunchProblems(ctx.root, branchTicket);
    if (unfinished.length) found.push(deny('verifier-launch', `preflight would fail: ${unfinished.join('; ')}. Finish the tasks in sdlc-implement (a task is done only with its test runs recorded, and every suite that covers a changed file has a fresh run), then launch the verifier.`));
  }
  return found;
}
