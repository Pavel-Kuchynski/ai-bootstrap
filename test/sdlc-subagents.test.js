import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { install } from '../src/installer.js';

// These tests run the hook as installed: .ai-bootstrap/hooks/ with the installed facts.mjs and rules.mjs.
let root;
let hook;

const git = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root, encoding: 'utf8' });
const write = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const names = (file) => spawnSync(process.execPath, ['.ai-bootstrap/rules.mjs', '--names', file], { cwd: root, encoding: 'utf8' }).stdout.trim();
const event = (name, input) => hook.run(name, { cwd: root, hook_event_name: name, ...input }, { CLAUDE_PROJECT_DIR: root });
const stop = (agent_type, agent_id = `${agent_type}-1`) => event('SubagentStop', { agent_type, agent_id });
const start = (agent_type, agent_id = `${agent_type}-1`) => event('SubagentStart', { agent_type, agent_id });

const task = (status, { tests = '- `test_a.py`: export returns rows', result = '' } = {}) =>
  `---\nticket: 42\ntask: 1\nstatus: ${status}\ndepends_on: []\n---\n\n# Task 1: export\n\n## What to do\nAdd export.\n\n## Tests (written first)\n${tests}\n\n## Done when\n- [ ] works\n\n## Result\n${result}\n\n## Side findings\nnone\n`;
const runs = '- Red: `pytest test_a.py` - 1 failed: NameError\n- Green: `pytest test_a.py` - 1 passed\n- Subset: `pytest` - 4 passed\n- Lint: `ruff check src` - clean\n';
// The run.mjs records behind `runs`, so the ledger backs every recorded run.
const ledger = (entries) => write('.sdlc/42/ledger.jsonl', entries.map(([kind, exit]) => `${JSON.stringify({ ts: '2026-12-09T00:00:00Z', task: 1, kind, command: 'pytest', exit, last: '' })}\n`).join(''));
const allRuns = () => ledger([['Red', 1], ['Green', 0], ['Subset', 0], ['Lint', 0]]);
const fullResult = () => `Changed \`src/a.py\`.\n\nRules applied (from rules.mjs --names):\n- ${names('src/a.py')}\n\nTest runs:\n${runs}`;

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-subagents-'));
  git('init', '-q', '-b', 'main');
  write('.gitignore', '.sdlc/\n');
  install({ cwd: root, profiles: ['sdlc'], targets: ['claude'] });
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  git('switch', '-q', '-c', 'feat/42-export');
  write('src/a.py', 'def export():\n    return []\n');
  write('.sdlc/42/discovery/code.md', '---\nticket: 42\nstatus: done\n---\n\n## Baseline state\n`pytest` - 3 passed. `git status --short`: clean\n');
  write('.sdlc/42/plan.md', '---\nticket: 42\nstatus: approved\n---\n\n## Acceptance criteria\n- [ ] export works\n- [ ] (post-deploy) dashboard\n');
  write('.sdlc/42/tasks/task1.md', task('in-progress'));
  hook = await import(pathToFileURL(path.join(root, '.ai-bootstrap/hooks/sdlc-hook.mjs')).href);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('install', () => {
  it('carries existing documentation claims from planning through implementation and review', () => {
    assert.match(read('.claude/skills/sdlc-plan/SKILL.md'), /Docs impact.*claim.*code.*config/i);
    assert.match(read('.claude/skills/sdlc-tasks/SKILL.md'), /Done when.*claim.*code.*config/i);
    assert.match(read('.claude/skills/sdlc-implement/implementer.md'), /compare.*existing claim.*code.*config/i);
    assert.match(read('.claude/skills/sdlc-implement/SKILL.md'), /Result.*claim.*code.*config/i);
    assert.match(read('.claude/skills/sdlc-review/reviewer.md'), /claim.*code.*config/i);
  });

  it('keeps permission cases, skipped checks and runtime evidence distinct through review', () => {
    const tasks = read('.claude/skills/sdlc-tasks/SKILL.md');
    const implementer = read('.claude/skills/sdlc-implement/implementer.md');
    for (const text of [tasks, implementer]) {
      assert.match(text, /success.*failure.*missing resource/i);
      assert.match(text, /out.of.scope.*den/i);
    }
    assert.match(implementer, /Result.*skipped.*why/i);
    assert.match(read('.claude/skills/sdlc-implement/SKILL.md'), /skipped.*required/i);
    assert.match(read('.claude/skills/sdlc-preflight/verifier.md'), /policy.*runtime/i);
    const reviewer = read('.claude/skills/sdlc-review/reviewer.md');
    assert.match(reviewer, /independently.*failure.*scope/i);
    assert.match(reviewer, /policy.*runtime/i);
  });

  it('registers the subagent hooks for the sdlc agents', () => {
    const { hooks } = JSON.parse(read('.claude/settings.json'));
    assert.equal(hooks.SubagentStart[0].matcher, 'sdlc-explorer|sdlc-implementer|sdlc-verifier|sdlc-reviewer');
    assert.equal(hooks.SubagentStop[0].matcher, 'sdlc-explorer|sdlc-implementer|sdlc-verifier|sdlc-reviewer|sdlc-stage');
    assert.match(hooks.SubagentStop[0].hooks[0].command, /sdlc-hook\.mjs" SubagentStop$/);
    assert.equal(hooks.PostToolUse[0].matcher, 'Agent|Task');
    assert.match(hooks.PostToolUse[0].hooks[0].command, /sdlc-hook\.mjs" PostToolUse$/);
  });
});

describe('implementer stop', () => {
  it('sends the subagent back while "Result" has no runs, at most twice', async () => {
    const first = await stop('sdlc-implementer');
    assert.equal(first.decision, 'block');
    assert.match(first.reason, /check 1 of 2/);
    assert.match(first.reason, /"Result" section of tasks\/task1\.md is empty/);
    assert.match(first.reason, /no run is recorded/);
    assert.match(first.reason, /no task records `src\/a\.py`/);
    assert.equal((await stop('sdlc-implementer')).decision, 'block');
    assert.equal(await stop('sdlc-implementer'), null, 'the third stop goes through');
  });

  it('asks for the Red run of a task that adds a test', async () => {
    write('.sdlc/42/tasks/task1.md', task('in-progress', { result: fullResult().replace(/- Red:.*\n/, '') }));
    const { reason } = await stop('sdlc-implementer');
    assert.match(reason, /adds a test, but "Test runs" has no Red run/);
    assert.doesNotMatch(reason, /Rules applied/);
  });

  it('separates an automatic CRLF run record from the task Result summary', async () => {
    const result = 'Filled in during execution: what changed.\n\n**Test runs:**\n- Lint: `ruff check src` - clean\n';
    write('.sdlc/42/tasks/task1.md', task('in-progress', { tests: 'none', result }).replace(/\n/g, '\r\n'));
    ledger([['Lint', 0]]);
    const { reason } = await stop('sdlc-implementer');
    assert.match(reason, /empty apart from template text and test evidence/);
    assert.match(reason, /summary missing; Changed files: section missing; Test runs: Red 0, Green 0, Subset 0, Lint 1/);
    assert.doesNotMatch(reason, /no run is recorded/);
  });

  it('does not ask for Red and Green when the task adds no test', async () => {
    write('.sdlc/42/tasks/task1.md', task('in-progress', { tests: 'none', result: fullResult().replace(/- (Red|Green):.*\n/g, '') }));
    ledger([['Subset', 0], ['Lint', 0]]);
    assert.equal(await stop('sdlc-implementer'), null);
  });

  it('accepts a checked README fix without an artificial Red and still checks the ledger', async () => {
    const result = 'Fixed the README link.\nChanged files:\n- README.md\n\nTest runs:\n- Subset: `check-links` - OK\n';
    fs.unlinkSync(path.join(root, 'src/a.py'));
    write('README.md', 'Project overview\n');
    write('.sdlc/42/tasks/task1.md', task('in-progress', { tests: 'No new code tests. Check links.', result }));
    assert.match((await stop('sdlc-implementer')).reason, /no Subset run/);
    write('.sdlc/42/ledger.jsonl', '{"task":1,"kind":"Subset","command":"check-links","exit":0}\n');
    assert.equal(await stop('sdlc-implementer'), null);
  });

  it('flags a "Rules applied" line that differs from rules.mjs --names', async () => {
    write('.sdlc/42/tasks/task1.md', task('in-progress', { result: fullResult().replace(/- src\/a\.py: .*/, '- src/a.py: python') }));
    assert.match((await stop('sdlc-implementer')).reason, /"Rules applied" does not match[\s\S]*task 1 `src\/a\.py`: script python; /);
  });

  it('agrees on SQS rules for CDK tests, handlers and mixed files from planning through preflight', async () => {
    const stack = 'infra/tests/test_stack.py';
    const handler = 'src/worker.py';
    const mixed = 'infra/tests/test_mixed.py';
    const fixture = 'tests/events.py';
    const cdk = `from aws_cdk import aws_sqs as sqs

def test_queue(stack, template):
    sqs.Queue(stack, "Jobs")
    template.resource_count_is("AWS::SQS::Queue", 1)
`;
    const worker = `def lambda_handler(event, context):
    for record in event["Records"]:
        process(record["body"])
`;
    write(stack, cdk);
    write(handler, worker);
    write(mixed, cdk + '\n' + worker);
    write(fixture, 'EMPTY_EVENT = {"Records": []}\n');
    const plan = (...files) => spawnSync(process.execPath, ['.ai-bootstrap/rules.mjs', ...files], { cwd: root, encoding: 'utf8' }).stdout;
    assert.doesNotMatch(plan(stack), /^## SQS-triggered Lambdas/m);
    assert.match(plan(handler), /^## SQS-triggered Lambdas/m);
    const review = /Review.*test_mixed\.py.*python-lambda-sqs.*CDK.*Records/i;
    const advisory = /Review.*events\.py.*python-lambda-sqs.*advisory.*Records/i;
    const output = plan(stack, handler, mixed, fixture);
    assert.match(output, review);
    assert.match(output, advisory);

    const lines = [stack, fixture, handler, mixed].map(names);
    for (const line of lines.slice(0, 2)) assert.doesNotMatch(line, /python-lambda-sqs/);
    assert.match(lines[0], /python-testing/);
    for (const line of lines.slice(2)) assert.match(line, /; python-lambda-sqs(?:;|$)/);
    const result = fullResult().replace('\n\nTest runs:', '\n- ' + lines.join('\n- ') + '\n\nTest runs:');
    write('.sdlc/42/tasks/task1.md', task('in-progress', { result }));
    allRuns();
    assert.equal(await stop('sdlc-implementer'), null);
    const facts = (await start('sdlc-verifier')).hookSpecificOutput.additionalContext;
    assert.match(facts, /## Rule-name gaps\n- none/);
    assert.match(facts, review);
    assert.match(facts, advisory);
    assert.match((await start('sdlc-reviewer')).hookSpecificOutput.additionalContext, review);

    write('.sdlc/42/tasks/task1.md', task('in-progress', { result: result.replaceAll('; python-lambda-sqs', '') }));
    const missing = (await start('sdlc-verifier')).hookSpecificOutput.additionalContext;
    assert.match(missing, /task 1 .*worker\.py.*script .*python-lambda-sqs/);
    assert.match(missing, /task 1 .*test_mixed\.py.*script .*python-lambda-sqs/);
    assert.doesNotMatch(missing, /task 1 .*(?:test_stack|events)\.py.*script/);
    const blocked = await stop('sdlc-implementer');
    assert.equal(blocked.decision, 'block');
    assert.match(blocked.reason, /"Rules applied" does not match/);
  });

  it('lets a complete task through', async () => {
    write('.sdlc/42/tasks/task1.md', task('in-progress', { result: fullResult() }));
    allRuns();
    assert.equal(await stop('sdlc-implementer'), null);
  });

  it('sends it back when the ledger does not back the recorded runs', async () => {
    write('.sdlc/42/tasks/task1.md', task('in-progress', { result: fullResult() }));
    ledger([['Red', 0], ['Green', 0]]);
    const { reason } = await stop('sdlc-implementer');
    assert.match(reason, /the ledger does not have \(Red is recorded, but every Red run through run\.mjs passed; Subset is recorded, but run\.mjs has no Subset run for this task; Lint is recorded/);
  });

  it('flags a missing active assignment at handback', async () => {
    write('.sdlc/42/tasks/task1.md', task('todo'));
    assert.match((await stop('sdlc-implementer')).reason, /no in-progress task/);
  });
});

describe('specialist handoff', () => {
  const artifact = 'verification/final-report-2.md';
  const report = '---\nticket: 42\nreport: 2\nstatus: passed\n---\n## Previous comments\n- [x] done\n## Comments\n### R2-1 [minor] `README.md:1`\nPrivate review detail.\n## Side findings\nnone\n## Summary\nReady.\n';
  const digest = (toolInput = {}) => event('PostToolUse', { tool_name: 'Agent', tool_input: {
    subagent_type: 'sdlc-reviewer', prompt: `SDLC artifact: .sdlc/42/${artifact}`, ...toolInput,
  } });

  const taskPath = '.sdlc/42/tasks/task1.md';
  const finish = async (file_path) => (await event('PreToolUse', {
    agent_type: 'sdlc-stage', tool_name: 'Edit',
    tool_input: { file_path, old_string: 'status: in-progress', new_string: 'status: done' },
  }))?.hookSpecificOutput;
  const taskDigest = async () => (await digest({
    subagent_type: 'sdlc-implementer', prompt: `SDLC artifact: ${taskPath}`,
  })).hookSpecificOutput.additionalContext;
  const relayExample = (kind) => {
    const line = read('.claude/skills/sdlc/SKILL.md').split('\n').find((line) => line.startsWith(`- ${kind}`));
    assert.ok(line?.includes(taskPath + '#result'), `${kind} relay should point to the task Result`);
    return line;
  };

  it('names the status writer in implementation, retry and fix briefs and at implementer launch', async () => {
    const instruction = (await start('sdlc-implementer')).hookSpecificOutput.additionalContext;
    assert.match(instruction, /sdlc-stage.*status.*Result.*Test runs.*return/i);
    const orchestrator = read('.claude/skills/sdlc/SKILL.md');
    assert.ok(orchestrator.includes(instruction.split('\n')[0]));
    for (const text of [instruction, orchestrator]) {
      assert.match(text, /implementer\.md.*run\.mjs.*--task <N>.*Subset/);
    }
    assert.match(orchestrator, /implementation and fix-round brief.*sdlc-stage.*task status/i);
    assert.match(read('.claude/skills/sdlc-implement/implementer.md'), /sdlc-stage.*changes task status.*Never edit frontmatter/i);
    assert.match(read('.claude/skills/sdlc-implement/SKILL.md'), /read the saved status.*Skip `done`[\s\S]*saved work.*step 5/i);
    assert.match(read('.claude/skills/sdlc-implement/SKILL.md'), /every.*brief.*fix.*retr.*sdlc-stage/i);
    for (const skill of ['sdlc-preflight', 'sdlc-review']) {
      assert.match(read(`.claude/skills/${skill}/SKILL.md`), /fix.*sdlc-stage.*status/i);
    }
  });

  it('keeps the routine report and relay short while the task retains the evidence', async () => {
    const result = fullResult();
    write(taskPath, task('in-progress', { result }));
    allRuns();
    const summary = await taskDigest();
    assert.match(summary, /Test runs: Red 1, Green 1, Subset 1, Lint 1/);
    const example = read('.claude/skills/sdlc-implement/implementer.md').split('\n').find((line) => line.includes(taskPath + '#result'));
    const relay = relayExample('Success');
    assert.ok(example && example.length <= 1000);
    assert.ok(`${relay}\n${summary}`.length <= 1000);
    assert.doesNotMatch([example, relay, summary].join('\n'), /pytest|ruff/);
    assert.equal(await stop('sdlc-implementer'), null);
    assert.ok(read(taskPath).includes(result));
    assert.match(read(taskPath), /status: in-progress/);
    assert.equal(await finish(taskPath), undefined);
  });

  it('retains both Red attempts when a setup error precedes the expected failure and Green', async () => {
    const result = fullResult().replace('- Red: `pytest test_a.py` - 1 failed: NameError', [
      '- Red: `pytest test_a.py` - setup error: missing fixture',
      '- Red: `pytest test_a.py` - 1 failed: expected 2 rows, got 0',
    ].join('\n'));
    write(taskPath, task('in-progress', { result }));
    ledger([['Red', 2], ['Red', 1], ['Green', 0], ['Subset', 0], ['Lint', 0]]);
    assert.match(await taskDigest(), /Test runs: Red 2, Green 1/);
    assert.equal(await finish(taskPath), undefined);
    write(taskPath, task('done', { result }));
    const facts = (await start('sdlc-verifier')).hookSpecificOutput.additionalContext;
    assert.match(facts, /ledger Red 2, Green 1/);
    assert.match(facts, /## Runs without ledger evidence .*\n- none/);
  });

  it('calls out missing Green evidence while the task stays in progress', async () => {
    write(taskPath, task('in-progress', { result: fullResult().replace(/- Green:.*\n/, '') }));
    ledger([['Red', 1], ['Subset', 0], ['Lint', 0]]);
    assert.match(await taskDigest(), /Status: in-progress\nTest runs: Red 1, Green 0/);
    assert.match((await stop('sdlc-implementer')).reason, /no Green run/);
    assert.match((await finish(taskPath)).permissionDecisionReason, /no Green run/);
    assert.match(relayExample('Incomplete'), /Green.*request.*evidence/i);
  });

  it('checks evidence for the fix task and resumes past it after the stage marks it done', async () => {
    write('.sdlc/42/discovery/issue.md', 'Export');
    write(taskPath, task('done', { result: fullResult() }));
    allRuns();
    const fix = '.sdlc/42/tasks/task2.md';
    write(fix, task('in-progress', { tests: 'none', result: 'Fixed export docs.\nTest runs:\n- Lint: `check` - clean\n' })
      .replace('task: 1', 'task: 2').replace('# Task 1: export', '# Task 2: fix verification/final-report-1.md'));
    const { ticketStatus } = await import(pathToFileURL(path.join(root, '.claude/skills/sdlc/status.mjs')).href);
    assert.deepEqual(ticketStatus(root, '42').tasks.next, { n: 2, status: 'in-progress' });
    assert.match((await finish(fix)).permissionDecisionReason, /no Lint run for this task/);
    fs.appendFileSync(path.join(root, '.sdlc/42/ledger.jsonl'), '{"task":2,"kind":"Lint","command":"check","exit":0}\n');
    assert.equal(await stop('sdlc-implementer'), null);
    assert.match(read(fix), /status: in-progress/);
    assert.equal(await finish(fix), undefined);
    write(fix, read(fix).replace('status: in-progress', 'status: done'));
    const resumed = ticketStatus(root, '42');
    assert.equal(resumed.tasks.next, null);
    assert.equal(resumed.stage, 7);
  });

  it('leaves a blocked task in progress with the access request in Result', async () => {
    const blocker = 'Export suite blocked. Grant read access to the test fixture or supply a local copy.';
    write(taskPath, task('in-progress', { result: blocker }));
    assert.match((await stop('sdlc-implementer')).reason, /no run is recorded/);
    assert.match(await taskDigest(), /Status: in-progress/);
    assert.match(relayExample('Blocked'), /read access.*local copy/);
    assert.ok(read(taskPath).includes(blocker));
  });

  it('reports the requested artifact and gives the caller a compact digest', async () => {
    write('.sdlc/42/verification/final-report-1.md', report.replace('report: 2', 'report: 1'));
    assert.match((await digest()).hookSpecificOutput.additionalContext, /final-report-2.md\nStatus: missing/);
    write(`.sdlc/42/${artifact}`, report);
    write('.sdlc/42/tasks/task1.md', task('done', { result: fullResult() }));
    const output = (await digest()).hookSpecificOutput;
    assert.equal(output.hookEventName, 'PostToolUse');
    assert.equal(output.additionalContext, [
      `SDLC result: .sdlc/42/${artifact}`, 'Status: passed', 'Review comments: critical 0, major 0, minor 1',
      'Test runs: Red 1, Green 1, Subset 1, Lint 1',
    ].join('\n'));
    assert.equal(await digest({ run_in_background: true }), null);
    assert.equal(await digest({ prompt: 'SDLC artifact: .sdlc/43/verification/final-report-2.md' }), null);
  });

  it('checks the artifact before the reviewer can hand back', async () => {
    write('.sdlc/42/verification/final-report-1.md', report.replace('report: 2', 'report: 1'));
    await start('sdlc-reviewer');
    const handback = () => event('PreToolUse', { tool_name: 'SubagentHandback', agent_type: 'sdlc-reviewer', agent_id: 'sdlc-reviewer-1' });
    const { hookSpecificOutput } = await handback();
    assert.equal(hookSpecificOutput.permissionDecision, 'deny');
    assert.match(hookSpecificOutput.permissionDecisionReason, /final-report-2.md was not written/);
    write(`.sdlc/42/${artifact}`, report);
    assert.equal(await handback(), null);
  });
});

describe('verifier', () => {
  const launch = () => event('PreToolUse', { tool_name: 'Agent', tool_input: { subagent_type: 'sdlc-verifier', description: 'd', prompt: 'Preflight for .sdlc/42/.' } });
  const preflight = (status, tasks = '- [x] Task 1: export — `src/a.py:1`') =>
    `---\nticket: 42\nstatus: ${status}\n---\n\n# Preflight\n\n## Tasks\n${tasks}\n\n## Acceptance criteria\n- [x] export works — test\n\n## Tests\n- Task 1: as recorded\n\n## Extra changes\nnone\n\n## Post-deploy\n- [ ] dashboard — not checked\n\n## Side findings\nnone\n`;

  it('is not launched while a task is unfinished', async () => {
    const out = await launch();
    assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
    assert.match(out.hookSpecificOutput.permissionDecisionReason, /preflight would fail: task 1 has `status: in-progress`/);
    write('.sdlc/42/tasks/task1.md', task('done', { result: fullResult() }));
    assert.match((await launch()).hookSpecificOutput.permissionDecisionReason, /run\.mjs has no Red/);
    allRuns();
    assert.equal(await launch(), null);
  });

  it('gets the fact sheet at start', async () => {
    write('.sdlc/42/tasks/task1.md', task('done', { result: fullResult() }));
    const context = (await start('sdlc-verifier')).hookSpecificOutput.additionalContext;
    assert.match(context, /instead of running facts\.mjs/);
    assert.match(context, /^# Preflight facts: ticket 42, base main$/m);
    assert.match(context, /^- task 1: status done; runs Red 1, Green 1, Subset 1, Lint 1; ledger none; rules recorded for 1 files$/m);
    assert.match(context, /^## Suite coverage .*\n- not checked: no "Test suites" map/m);
  });

  it('checks preflight.md when it stops', async () => {
    await start('sdlc-verifier');
    assert.match((await stop('sdlc-verifier')).reason, /preflight\.md was not written/);

    write('.sdlc/42/verification/preflight.md', preflight('passed', '- [ ] Task 1: export — not done'));
    const { reason } = await stop('sdlc-verifier', 'sdlc-verifier-2');
    assert.match(reason, /`status: passed` with unchecked items in "Tasks"/);
    assert.match(reason, /plan\.md:7 .*unchecked pre-deploy criterion/);

    write('.sdlc/42/plan.md', read('.sdlc/42/plan.md').replace('- [ ] export', '- [x] export'));
    write('.sdlc/42/verification/preflight.md', preflight('passed'));
    assert.equal(await stop('sdlc-verifier', 'sdlc-verifier-3'), null);
  });

  it('notices a preflight.md left over from an earlier run', async () => {
    write('.sdlc/42/verification/preflight.md', preflight('failed'));
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(path.join(root, '.sdlc/42/verification/preflight.md'), old, old);
    await start('sdlc-verifier', 'v-new');
    assert.match((await stop('sdlc-verifier', 'v-new')).reason, /not rewritten in this run/);
  });
});

describe('reviewer', () => {
  const report = (n, status, comments = '', previous = '') =>
    `---\nticket: 42\nreport: ${n}\nstatus: ${status}\n---\n\n# Review ${n}\n\n${n > 1 ? `## Previous comments\n${previous}\n\n` : ''}## Comments\n${comments}\n\n## Side findings\nnone\n\n## Summary\nOk.\n`;

  it('requires an actual issue reference for reviews of source-linked plans', async () => {
    write('.sdlc/42/discovery/issue.md', '## Issue text\nPreserve IDs on every exported row.');
    write('.sdlc/42/plan.md', read('.sdlc/42/plan.md').replace('[ ] export works', '[x] Every row (discovery/issue.md:2)'));
    await start('sdlc-reviewer');
    const path = '.sdlc/42/verification/final-report-1.md';
    write(path, report(1, 'passed', 'none'));
    assert.match((await stop('sdlc-reviewer')).reason, /counterexample/);
    write(path, report(1, 'passed', 'none').replace('Ok.', 'discovery/issue.md:2 — missing ID on row two fails the new test.'));
    assert.equal(await stop('sdlc-reviewer'), null);
  });

  it('gets the changed files and the rule texts at start', async () => {
    fs.rmSync(path.join(root, 'src/a.py'));
    write('src/b.ts', 'export const b = 1;\n');
    const context = (await start('sdlc-reviewer')).hookSpecificOutput.additionalContext;
    assert.match(context, /Write verification\/final-report-1\.md/);
    assert.match(context, /^- `src\/b\.ts`$/m);
    assert.match(context, /do not run it again[\s\S]*Project rules for `src\/b\.ts`[\s\S]*## TypeScript/);
  });

  it('gets only the rule names when the texts are too long', async () => {
    const context = (await start('sdlc-reviewer')).hookSpecificOutput.additionalContext;
    assert.match(context, /too long to inject; run rules\.mjs/);
    assert.match(context, /^src\/a\.py: python; python-naming; python-logging; python-code-review$/m);
    assert.doesNotMatch(context, /Project rules for/);
  });

  it('checks the report it was expected to write', async () => {
    await start('sdlc-reviewer');
    assert.match((await stop('sdlc-reviewer')).reason, /final-report-1\.md was not written/);

    write('.sdlc/42/verification/final-report-1.md', report(1, 'passed', '### R1-1 [major] `src/a.py:1`\nNo empty case.'));
    assert.match((await stop('sdlc-reviewer')).reason, /`status: passed` with 1 critical or major comments/);

    write('.sdlc/42/verification/final-report-1.md', report(1, 'changes-requested', '### R1-1 [minor] `src/a.py:1`\nWording.'));
    assert.equal(await stop('sdlc-reviewer'), null, 'the third stop of the same run goes through');
  });

  it('flags a changes-requested report with only minor comments', async () => {
    await start('sdlc-reviewer', 'r-2');
    write('.sdlc/42/verification/final-report-1.md', report(1, 'changes-requested', '### R1-1 [minor] `src/a.py:1`\nWording.'));
    assert.match((await stop('sdlc-reviewer', 'r-2')).reason, /minor comments do not block, set passed/);
  });

  it('expects the next report number and its "Previous comments"', async () => {
    write('.sdlc/42/verification/final-report-1.md', report(1, 'changes-requested', '### R1-1 [major] `src/a.py:1`\nBug.'));
    await start('sdlc-reviewer', 'r-3');
    write('.sdlc/42/verification/final-report-2.md', report(2, 'passed', 'none', '- [ ] R1-1: not fixed'));
    assert.match((await stop('sdlc-reviewer', 'r-3')).reason, /0 critical or major comments and 1 previous comments not fixed/);
    write('.sdlc/42/verification/final-report-2.md', report(2, 'passed', 'none', '- [x] R1-1: fixed'));
    assert.equal(await stop('sdlc-reviewer', 'r-3'), null);
  });
});
