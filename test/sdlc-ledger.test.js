import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { install } from '../src/installer.js';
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
  it('passes the exit code and output through and records the run for the task in progress', () => {
    const red = runMjs('Red', '--', 'node -e "console.log(\'1 failing\'); process.exit(1)"');
    assert.equal(red.status, 1);
    assert.match(red.stdout, /1 failing/);
    assert.match(red.stderr, /run\.mjs: recorded Red for task 2, exit 1\. For "Test runs":\n- Red: `node -e .+` - exit 1: 1 failing/);
    assert.equal(runMjs('Green', '--task', '1', '--', 'node', '-e', 'console.log("ok")').status, 0);
    assert.deepEqual(
      ledger().map(({ task, kind, exit, last }) => ({ task, kind, exit, last })),
      [
        { task: 2, kind: 'Red', exit: 1, last: '1 failing' },
        { task: 1, kind: 'Green', exit: 0, last: 'ok' },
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
});

describe('facts.mjs with a ledger', () => {
  it('lists recorded runs the ledger does not back', () => {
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
