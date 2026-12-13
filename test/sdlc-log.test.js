import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { install } from '../src/installer.js';

// The hook log as installed: both hooks write .sdlc/hook-log.jsonl, log-summary.mjs reads it.
let root;
let hook;

const git = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root, encoding: 'utf8' });
const write = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const logFile = () => path.join(root, '.sdlc', 'hook-log.jsonl');
const entries = () => (fs.existsSync(logFile()) ? fs.readFileSync(logFile(), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
const ON = { SDLC_HOOKS_LOG: '1' };
const event = (name, input, extra = ON) => hook.run(name, { cwd: root, hook_event_name: name, ...input }, { CLAUDE_PROJECT_DIR: root, ...extra });
const script = (rel, args, input, extra = ON) => spawnSync(process.execPath, [path.join(root, rel), ...args], { cwd: root, input, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root, ...extra } });

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-log-'));
  git('init', '-q', '-b', 'main');
  write('.gitignore', '.sdlc/\n');
  install({ cwd: root, profiles: ['sdlc'], targets: ['claude'] });
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  git('switch', '-q', '-c', 'feat/42-export');
  write('.sdlc/42/plan.md', '---\nticket: 42\nstatus: approved\n---\n');
  write('.sdlc/42/tasks/task1.md', '---\nticket: 42\ntask: 1\nstatus: in-progress\n---\n\n## Result\n');
  hook = await import(pathToFileURL(path.join(root, '.ai-bootstrap/hooks/sdlc-hook.mjs')).href);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('hook log', () => {
  it('is off unless SDLC_HOOKS_LOG is set', async () => {
    await event('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'git add -A' } }, {});
    assert.equal(fs.existsSync(logFile()), false);
  });

  it('records cumulative subagent usage without double counting repeated stops', async () => {
    const transcript = path.join(root, 'agent.jsonl');
    const message = (id, output) => JSON.stringify({ type: 'assistant', message: { id, model: 'test', usage: { input_tokens: 10, output_tokens: output } } });
    fs.writeFileSync(transcript, [message('a', 1), message('a', 3)].join('\n'));
    const input = { agent_type: 'sdlc-stage', agent_id: 'a1', agent_transcript_path: transcript };
    await event('SubagentStop', input);
    fs.appendFileSync(transcript, '\n' + message('b', 2));
    await event('SubagentStop', input);
    assert.equal(entries().at(-1).usage.output, 5);
    const output = script('.ai-bootstrap/hooks/log-summary.mjs', [], '').stdout;
    assert.match(output, /latest cumulative snapshot per agent/);
    assert.equal((output.match(/sdlc-stage\s+a1/g) ?? []).length, 1);
  });

  it('records every SDLC hook call with its checks, decisions and duration', async () => {
    await event('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'git status' } });
    await event('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'git stash' }, agent_type: 'sdlc-implementer' });
    await event('SubagentStop', { agent_type: 'sdlc-implementer', agent_id: 'a1' });
    await event('UserPromptSubmit', { prompt: 'continue' });
    const [allowed, denied, blocked, status] = entries();
    assert.deepEqual({ ...allowed, ts: 0, ms: 0 }, { ts: 0, hook: 'sdlc', event: 'PreToolUse', tool: 'Bash', agent: null, ticket: '42', ms: 0, results: [] });
    assert.deepEqual(denied.results, [{ check: 'git-state', decision: 'deny', detail: denied.results[0].detail }]);
    assert.match(denied.results[0].detail, /^`git stash` changes git state, and sdlc-implementer must not do that\./);
    assert.equal(denied.agent, 'sdlc-implementer');
    assert.deepEqual(blocked.results.map((r) => [r.check, r.decision]), [['sdlc-implementer-stop', 'block']]);
    assert.match(blocked.results[0].detail, /^the "Result" section of tasks\/task1\.md is empty apart from template text and test evidence; write what changed \| no run is recorded/);
    assert.match(blocked.results[0].detail, /summary missing; Changed files: section missing; Test runs: Red 0, Green 0, Subset 0, Lint 0/);
    assert.deepEqual(status.results.map((r) => [r.check, r.decision]), [['status-line', 'context']]);
    assert.ok(Number.isInteger(denied.ms));
  });

  it('records the rules hook and hook errors in the same file', () => {
    const edit = JSON.stringify({ session_id: `log-${process.pid}-${Date.now()}`, cwd: root, tool_name: 'Edit', tool_input: { file_path: path.join(root, 'src/a.ts') } });
    assert.equal(script('.ai-bootstrap/rules.mjs', ['--hook'], edit).status, 0);
    assert.equal(script('.ai-bootstrap/hooks/sdlc-hook.mjs', ['PreToolUse'], 'not json').status, 0);
    const [rules, error] = entries();
    assert.equal(rules.hook, 'rules');
    assert.deepEqual(rules.results.map((r) => [r.check, r.decision, r.rules]), [['rules', 'context', ['typescript', 'javascript-async-ui']]]);
    assert.equal(error.hook, 'sdlc');
    assert.match(error.error, /JSON/);
  });
});

describe('log-summary.mjs', () => {
  it('summarises calls, decisions per check and agent, errors and the latest decisions', async () => {
    await event('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'git status' } });
    await event('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'git add -A' } });
    await event('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'git checkout main' }, agent_type: 'sdlc-verifier' });
    script('.ai-bootstrap/hooks/sdlc-hook.mjs', ['PreToolUse'], 'not json');
    const out = script('.ai-bootstrap/hooks/log-summary.mjs', [], '').stdout;
    assert.match(out, /^# Hook log: 4 entries, /);
    assert.match(out, /^Tickets: 42$/m);
    assert.match(out, /^sdlc PreToolUse Bash\s+3\s+\d+\s+\d+$/m);
    assert.match(out, /^staging\s+deny\s+1\s+main 1$/m);
    assert.match(out, /^git-state\s+deny\s+1\s+sdlc-verifier 1$/m);
    assert.match(out, /^## Errors \(1\)\n- .+ sdlc PreToolUse/m);
    assert.match(out, /## Latest denials, prompts and blocks \(2 of 2\)\n- .+ deny staging \(main, Bash\): `git add` with -A/);
  });

  it('says how to turn the log on when there is none', () => {
    const result = script('.ai-bootstrap/hooks/log-summary.mjs', [], '');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /SDLC_HOOKS_LOG=1/);
  });
});
