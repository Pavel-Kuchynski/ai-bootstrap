import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { install } from '../src/installer.js';
import { runEvidence } from '../profiles/sdlc/skills/sdlc-preflight/facts.mjs';
import { commandLine, lastLine, parseArgs } from '../profiles/sdlc/skills/sdlc-implement/run.mjs';

// run.mjs, the ledger checks in facts.mjs and the hook gates, as installed for Claude Code.
let root;
let hook;

const git = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root, encoding: 'utf8' });
const write = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const doc = (state, body = '') => `---\nticket: 42\nstatus: ${state}\n---\n\n${body}`;
const runMjs = (...args) => spawnSync(process.execPath, ['.claude/skills/sdlc-implement/run.mjs', ...args], { cwd: root, encoding: 'utf8' });
const runWorker = (cwd, ...args) => promisify(execFile)(process.execPath, ['.claude/skills/sdlc-implement/run.mjs', ...args], { cwd });
const parallel = (action) => spawnSync(process.execPath, ['.claude/skills/sdlc-implement/parallel.mjs', action], { cwd: root, encoding: 'utf8' });
const ledger = () => (fs.existsSync(path.join(root, '.sdlc/42/ledger.jsonl')) ? read('.sdlc/42/ledger.jsonl').trim().split('\n').map((l) => JSON.parse(l)) : []);
const pre = (tool_name, tool_input) => hook.run('PreToolUse', { cwd: root, tool_name, tool_input }, { CLAUDE_PROJECT_DIR: root });

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-ledger-'));
  git('init', '-q', '-b', 'main');
  write('.gitignore', '.sdlc/\n');
  install({ cwd: root, profiles: ['sdlc'], targets: ['claude'] });
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  git('switch', '-q', '-c', 'feat/42-export');
  write('.sdlc/42/plan.md', doc('approved', '## Acceptance criteria\n- [ ] works\n'));
  write('.sdlc/42/tasks/task1.md', doc('done', '## Result\n- Red: `t` - 1 failed\n- Green: `t` - 1 passed\n'));
  write('.sdlc/42/tasks/task2.md', doc('in-progress', '## Result\n'));
  hook = await import(pathToFileURL(path.join(root, '.ai-bootstrap/hooks/sdlc-hook.mjs')).href);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('run.mjs arguments', () => {
  it('reads the kind, an optional task and the command after --', () => {
    assert.deepEqual(parseArgs(['red', '--task', '3', '--', 'pytest', '-q']), { kind: 'Red', task: 3, suite: null, command: ['pytest', '-q'] });
    assert.deepEqual(parseArgs(['Lint', '--', 'ruff check src']), { kind: 'Lint', task: null, suite: null, command: ['ruff check src'] });
    for (const bad of [['Red'], ['Blue', '--', 'x'], ['Red', '--task', 'x', '--', 'y']]) assert.equal(parseArgs(bad), null, bad.join(' '));
  });

  it('reads an optional suite name', () => {
    assert.deepEqual(parseArgs(['Subset', '--suite', 'Infra-Unit', '--task', '2', '--', 'pytest']), { kind: 'Subset', task: 2, suite: 'infra-unit', command: ['pytest'] });
    for (const bad of [['Subset', '--suite', '--', 'x'], ['Subset', '--suite', '', '--', 'x']]) assert.equal(parseArgs(bad), null, bad.join(' '));
  });

  it('keeps one argument as typed and quotes several where needed', () => {
    assert.equal(commandLine(['npm test && npm run lint']), 'npm test && npm run lint');
    assert.equal(commandLine(['node', '--test', 'test/a b.js']), 'node --test "test/a b.js"');
  });

  it('keeps the last non-empty output line, shortened', () => {
    assert.equal(lastLine('a\n\n  # pass 3  \n\n'), '# pass 3');
    assert.equal(lastLine('x'.repeat(300)).length, 200);
  });
});

describe('run.mjs process', () => {
  it('rejects an unbound run before executing it and keeps global checks out of the ledger', () => {
    write('.sdlc/42/tasks/task2.md', doc('todo'));
    const cmd = 'node -e "process.exit(7)"';
    assert.equal(runMjs('Lint', '--', cmd).status, 2);
    assert.equal(runMjs('Lint', '--task', '2', '--', cmd).status, 2);
    assert.equal(runMjs('Lint', '--global', '--', cmd).status, 7);
    assert.deepEqual(ledger(), []);
  });

  it('catches a skipped status transition at launch, handback and preflight', async () => {
    const file = '.sdlc/42/tasks/task2.md';
    const prompt = 'SDLC artifact: ' + file;
    const launch = () => pre('Agent', { subagent_type: 'sdlc-implementer', prompt });
    write(file, doc('todo'));
    assert.match((await launch())?.hookSpecificOutput.permissionDecisionReason ?? '', /in-progress/);
    write(file, doc('in-progress'));
    assert.match((await launch()).hookSpecificOutput.permissionDecisionReason, /task 1/);
    write(file, doc('done', '## Result\nDone.\nTest runs:\n- Lint: `lint` - exit 0\n'));
    const handback = await hook.run('SubagentStop', { cwd: root, agent_type: 'sdlc-implementer',
      last_assistant_message: prompt }, { CLAUDE_PROJECT_DIR: root });
    assert.match(handback.reason, /in-progress/);
    const check = await pre('Agent', { subagent_type: 'sdlc-verifier', prompt: '.sdlc/42/' });
    assert.match(check.hookSpecificOutput.permissionDecisionReason, /task 2.*Lint/);
  });
  it('passes the exit code and output through and records the run for the task in progress', () => {
    const red = runMjs('Red', '--', 'node -e "console.log(\'1 failing\'); process.exit(1)"');
    assert.equal(red.status, 1);
    assert.match(red.stdout, /1 failing/);
    assert.match(red.stderr, /run\.mjs: recorded Red for task 2, exit 1\. For "Test runs":\n- Red: `node -e .+` - exit 1: 1 failing/);
    assert.equal(runMjs('Green', '--task', '1', '--', 'node -e "0"').status, 2, 'closed task');
    assert.equal(runMjs('Green', '--task', '2', '--', 'node', '-e', 'console.log("ok")').status, 0);
    assert.deepEqual(
      ledger().map(({ task, kind, exit, last }) => ({ task, kind, exit, last })),
      [
        { task: 2, kind: 'Red', exit: 1, last: '1 failing' },
        { task: 2, kind: 'Green', exit: 0, last: 'ok' },
      ],
    );
  });

  it('adds actual runs to Result without changing other sections or CRLF', () => {
    write('.sdlc/42/tasks/task2.md', doc('in-progress', '## Result\nWorked.\n\nTest runs:\n- Lint: `old` - exit 0\n\n## Side findings\n- keep\n').replace(/\n/g, '\r\n'));
    assert.equal(runMjs('Green', '--', 'node -e "console.log(42)"').status, 0);
    const task = read('.sdlc/42/tasks/task2.md');
    assert.match(task, /Test runs:\r\n- Green:.*exit 0: 42\r\n- Lint:/);
    assert.match(task, /## Side findings\r\n- keep/);
    assert.doesNotMatch(task, /(?<!\r)\n/);
  });

  it('preserves the cause of a delayed reproduction and permits evidence repair only for invalid tasks', async () => {
    const edit = { file_path: path.join(root, '.sdlc/42/tasks/task1.md'), old_string: 'status: done', new_string: 'status: in-progress' };
    assert.equal(await hook.run('PreToolUse', { cwd: root, tool_name: 'Edit', tool_input: edit, agent_type: 'sdlc-stage' }, { CLAUDE_PROJECT_DIR: root }), null);
    assert.equal(runMjs('Red', '--task', '2', '--reproduction', 'missing original', '--', 'node -e "process.exit(1)"').status, 1);
    assert.equal(ledger()[0].reproduction, 'missing original');
    assert.match(read('.sdlc/42/tasks/task2.md'), /late reproduction/);
  });

  it('runs but records nothing off a ticket branch', () => {
    git('switch', '-q', 'main');
    const result = runMjs('Subset', '--', 'node -e "0"');
    assert.equal(result.status, 0);
    assert.match(result.stderr, /not recorded: no ticket branch/);
    assert.deepEqual(ledger(), []);
  });

  it('prints the usage for bad arguments', () => {
    const result = runMjs('Red');
    assert.equal(result.status, 2);
    assert.match(result.stderr, /^usage:/);
  });

  it('requires an explicit task before running a command when two tasks are active', () => {
    write('.sdlc/42/tasks/task3.md', doc('in-progress', '## Result\n'));
    const result = runMjs('Lint', '--', 'node -e "process.exit(5)"');
    assert.equal(result.status, 2);
    assert.match(result.stderr, /more than one task is in progress; pass --task/);
    assert.deepEqual(ledger(), []);
  });

  it('marks suite evidence stale if covered files change during the command', () => {
    write('.sdlc/42/discovery/code.md', '## Tests\nTest suites:\n- unit: `node -e "0"` - covers `*.js`\n');
    write('a.js', 'before');
    const result = runMjs('Subset', '--suite', 'unit', '--', 'node -e "require(\'node:fs\').writeFileSync(\'a.js\', \'after\')"');
    assert.equal(result.status, 1);
    assert.equal(ledger()[0].unstable, true);
    assert.match(result.stderr, /covered files changed during this run/);
    const facts = spawnSync(process.execPath, ['.claude/skills/sdlc-preflight/facts.mjs', '42'], { cwd: root, encoding: 'utf8' });
    assert.match(facts.stdout, /unit.*STALE/);
  });
});

describe('parallel implementation', () => {
  const taskFile = (n) => `.sdlc/42/tasks/task${n}.md`;
  const task = (state, files, dependencies = []) =>
    doc(state, '## Result\n\n## Side findings\nnone\n')
      .replace('\n---\n', `\ndepends_on: ${JSON.stringify(dependencies)}\nparallel_paths: ${JSON.stringify(files)}\n---\n`);

  it('selects disjoint, ready tasks and safely integrates their worktree results on retry', async () => {
    write('prerequisite.js', 'available in both worker worktrees');
    write(taskFile(2), task('todo', ['first.js'], [1]));
    write(taskFile(3), task('todo', ['first.js']));
    write(taskFile(4), task('todo', ['blocked.js'], [2]));
    write(taskFile(5), task('todo', ['second file.js']));
    const prepare = parallel('prepare');
    assert.equal(prepare.status, 0, prepare.stderr);
    const batch = JSON.parse(prepare.stdout);
    assert.equal(batch.mode, 'parallel');
    assert.deepEqual(batch.tasks.map(({ task }) => task), [2, 5]);
    assert.deepEqual(JSON.parse(parallel('prepare').stdout), batch);
    for (const { task: n } of batch.tasks) {
      write(taskFile(n), read(taskFile(n)).replace('status: todo', 'status: in-progress'));
    }
    const [first, second] = batch.tasks;
    const handback = await hook.run('SubagentStop', {
      cwd: root,
      agent_id: 'worker-5',
      agent_type: 'sdlc-implementer',
      last_assistant_message: `SDLC artifact: ${second.artifact}`,
    }, { CLAUDE_PROJECT_DIR: root });
    assert.match(handback.reason, /Found in task 5 Result/);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(second.cwd, '.sdlc/42/tmp/hook-state.json'), 'utf8')).blocks,
      { 'implementer:task5': 1 });

    await Promise.all(batch.tasks.map(async ({ task: n, cwd }, i) => {
      const filename = ['first.js', 'second file.js'][i];
      assert.equal(fs.readFileSync(path.join(cwd, 'prerequisite.js'), 'utf8'), read('prerequisite.js'));
      fs.writeFileSync(path.join(cwd, filename), `task ${n}`);
      const result = path.join(cwd, taskFile(n));
      fs.writeFileSync(result, fs.readFileSync(result, 'utf8').replace('## Result\n', `## Result\nImplemented task ${n}.\n\nChanged files:\n- \`${filename}\`\n`));
      await assert.rejects(runWorker(cwd, 'Lint', '--task', n === 2 ? '5' : '2', '--', 'node -e "0"'), /this parallel worktree requires --task/);
      await runWorker(cwd, 'Lint', '--task', String(n), '--', 'node -e "0"');
    }));
    assert.equal(fs.existsSync(path.join(first.cwd, 'second file.js')), false);
    assert.equal(fs.existsSync(path.join(second.cwd, 'first.js')), false);
    assert.equal(fs.existsSync(path.join(root, 'first.js')), false);
    const digest = await hook.run('PostToolUse', {
      cwd: root,
      tool_name: 'Agent',
      tool_input: { subagent_type: 'sdlc-implementer', prompt: `SDLC artifact: ${second.artifact}` },
    }, { CLAUDE_PROJECT_DIR: root });
    assert.match(digest.hookSpecificOutput.additionalContext, /tasks\/task5\.md[\s\S]*Lint 1/);

    const extra = path.join(first.cwd, 'prerequisite.js');
    fs.writeFileSync(extra, 'out of scope');
    const conflict = parallel('integrate');
    assert.equal(conflict.status, 1);
    assert.match(conflict.stderr, /Task 2 changed paths outside its parallel scope: prerequisite.js/);
    assert.equal(fs.existsSync(path.join(root, 'first.js')), false);
    fs.writeFileSync(extra, read('prerequisite.js'));

    write('user-edit.js', 'new canonical change');
    const changed = parallel('integrate');
    assert.equal(changed.status, 1);
    assert.match(changed.stderr, /ticket checkout changed during parallel work/);
    fs.rmSync(path.join(root, 'user-edit.js'));

    const integrated = parallel('integrate');
    assert.equal(integrated.status, 0, integrated.stderr);
    assert.deepEqual(JSON.parse(integrated.stdout), { mode: 'integrated', tasks: [2, 5] });
    assert.equal(read('first.js'), 'task 2');
    assert.equal(read('second file.js'), 'task 5');
    assert.equal(git('diff', '--cached', '--name-only').stdout.trim(), '');
    assert.match(read(taskFile(2)), /status: in-progress[\s\S]*Implemented task 2[\s\S]*Lint:/);
    assert.match(read(taskFile(5)), /status: in-progress[\s\S]*Implemented task 5[\s\S]*Lint:/);
    assert.deepEqual(ledger().map(({ task }) => task).sort((a, b) => a - b), [2, 5]);

    const batchFile = '.sdlc/42/tmp/parallel.json';
    write(batchFile, JSON.stringify({ ...JSON.parse(read(batchFile)), integrated: false }));
    const retry = parallel('integrate');
    assert.equal(retry.status, 0, retry.stderr);
    assert.equal(ledger().length, 2);
  });
});

describe('facts.mjs with a ledger', () => {
  it('keeps historical documentation checks separate from new test chronology', () => {
    const task = {
      n: 8, runs: { Red: 1, Green: 2 }, changed: ['backend/open_connection/README.md'],
      text: '## Tests (written first)\r\nNo new code tests. Red: count differs. Green: count matches.\r\n',
    };
    const entries = [
      { task: 8, kind: 'Green', command: 'python -m unittest', exit: 0 },
      { task: 8, kind: 'Red', command: 'check-count', exit: 1 },
      { task: 8, kind: 'Green', command: 'check-count', exit: 0 },
    ];
    assert.deepEqual(runEvidence(task, entries), []);
    assert.match(runEvidence(task, entries.slice(0, 1)).join(), /no Red run/);
    assert.match(runEvidence(task, entries.slice(0, 2)).join(), /before Red/);
    assert.match(runEvidence(task, [...entries.slice(0, 2), entries[0]]).join(), /before Red/);
    assert.match(runEvidence({ ...task, changed: [...task.changed, 'handler.py'] }, entries).join(), /before Red/);
    assert.match(runEvidence({ ...task, text: '## Tests\n- Add a new doctest.' }, entries).join(), /before Red/);
  });

  it('distinguishes chronological Red/Green from setup failures, late or unrelated evidence', () => {
    const task = { n: 1, runs: { Red: 1, Green: 1 } };
    const red = { task: 1, kind: 'Red', exit: 1 };
    const green = { task: 1, kind: 'Green', exit: 0 };
    assert.deepEqual(runEvidence(task, [red, green]), []);
    assert.match(runEvidence(task, [green, red]).join(), /before Red/);
    for (const change of [{ task: null }, { task: 2 }, { setupError: true }, { reproduction: true }, { unstable: true }]) {
      assert.ok(runEvidence(task, [{ ...red, ...change }, green]).length);
    }
  });

  it('lists recorded runs the ledger does not back', () => {
    write('.sdlc/42/tasks/task1.md', read('.sdlc/42/tasks/task1.md').replace('status: done', 'status: in-progress'));
    runMjs('Red', '--task', '1', '--', 'node -e "0"');
    const out = spawnSync(process.execPath, ['.claude/skills/sdlc-preflight/facts.mjs', '42'], { cwd: root, encoding: 'utf8' }).stdout;
    assert.match(out, /^## Runs without ledger evidence \(1 runs in ledger\.jsonl\)\n- task 1: Red is recorded, but every Red run through run\.mjs passed\n- task 1: Green is recorded, but run\.mjs has no Green run for this task$/m);
  });
});

describe('hook gates', () => {
  it('lets only run.mjs write the ledger', async () => {
    const out = (await pre('Write', { file_path: path.join(root, '.sdlc/42/ledger.jsonl'), content: '{}' })).hookSpecificOutput;
    assert.equal(out.permissionDecision, 'deny');
    assert.match(out.permissionDecisionReason, /written only by sdlc-implement\/run\.mjs/);
  });

  it('asks the developer when the plan is marked approved', async () => {
    write('.sdlc/42/plan.md', doc('draft', '## Goal\nExport.\n'));
    const approve = (await pre('Edit', { file_path: path.join(root, '.sdlc/42/plan.md'), old_string: 'status: draft', new_string: 'status: approved' })).hookSpecificOutput;
    assert.equal(approve.permissionDecision, 'ask');
    assert.match(approve.permissionDecisionReason, /approve the plan of ticket 42\?/);
    assert.equal(await pre('Edit', { file_path: path.join(root, '.sdlc/42/plan.md'), old_string: 'Export.', new_string: 'Export as CSV.' }), null, 'other edits of a draft');
  });

  it('does not ask for edits of an approved plan', async () => {
    assert.equal(await pre('Edit', { file_path: path.join(root, '.sdlc/42/plan.md'), old_string: '- [ ] works', new_string: '- [x] works' }), null);
  });
});
