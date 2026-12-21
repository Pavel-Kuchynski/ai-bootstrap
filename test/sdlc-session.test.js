import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { install } from '../src/installer.js';
import { nextAction } from '../profiles/sdlc/skills/sdlc-ship/next.mjs';

// The hook and status.mjs as installed: .ai-bootstrap/hooks/ and .claude/skills/sdlc/status.mjs.
let root;
let hook;
let status;

const git = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root, encoding: 'utf8' });
const write = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const doc = (state, body = '') => `---\nticket: 42\nstatus: ${state}\n---\n\n${body}`;
const env = (extra = {}) => ({ CLAUDE_PROJECT_DIR: root, ...extra });
const event = (name, input, extra) => hook.run(name, { cwd: root, hook_event_name: name, ...input }, env(extra));
const context = (out) => out?.hookSpecificOutput.additionalContext ?? null;
const stage = () => status.ticketStatus(root, '42').stage;

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-session-'));
  git('init', '-q', '-b', 'main');
  write('.gitignore', '.sdlc/\n');
  install({ cwd: root, profiles: ['sdlc'], targets: ['claude'] });
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  git('switch', '-q', '-c', 'feat/42-export');
  hook = await import(pathToFileURL(path.join(root, '.ai-bootstrap/hooks/sdlc-hook.mjs')).href);
  status = await import(pathToFileURL(path.join(root, '.claude/skills/sdlc/status.mjs')).href);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('status.mjs', () => {
  it('finds the stage the way the orchestrator table does', () => {
    write('.sdlc/42/plan.md', doc('draft'));
    assert.equal(stage(), 1, 'no issue.md yet');
    write('.sdlc/42/discovery/issue.md', doc('done'));
    write('.sdlc/42/discovery/code.md', doc('done'));
    assert.equal(stage(), 4, 'the plan is a draft');
    write('.sdlc/42/plan.md', doc('approved'));
    assert.equal(stage(), 5);
    write('.sdlc/42/tasks/task1.md', doc('done'));
    write('.sdlc/42/tasks/task2.md', doc('todo'));
    assert.equal(stage(), 6);
    write('.sdlc/42/tasks/task2.md', doc('done'));
    write('.sdlc/42/verification/preflight.md', doc('passed'));
    write('.sdlc/42/verification/final-report-1.md', doc('changes-requested'));
    assert.equal(stage(), 8);
    write('.sdlc/42/verification/final-report-2.md', doc('passed'));
    assert.equal(stage(), 9);
    write('.sdlc/42/verification/post-deploy.md', doc('pending'));
    assert.equal(stage(), 10);
  });

  it('renders one status line', () => {
    write('.sdlc/42/discovery/issue.md', doc('done'));
    write('.sdlc/42/discovery/code.md', doc('done', '## Side findings\n- outdated README tree\n'));
    write('.sdlc/42/plan.md', doc('approved'));
    write('.sdlc/42/tasks/task1.md', doc('done'));
    write('.sdlc/42/tasks/task2.md', doc('in-progress'));
    assert.equal(
      status.renderStatus(status.ticketStatus(root, '42')),
      'SDLC #42: stage 6 of 10 (development); tasks 1 of 2 done, next task 2 (in-progress); preflight not run; review not run; side findings 1, decisions recorded 0, unresolved statements 1.',
    );
  });

  it('collects side findings from every artifact and counts decision rows', () => {
    write('.sdlc/42/discovery/code.md', doc('done', '## Side findings\n- vulnerable lodash\n  - detail line\n\n## Other\n- not a finding\n'));
    write('.sdlc/42/tasks/task1.md', doc('done', '## Result\nok\n\n## Side findings\nnone\n'));
    write('.sdlc/42/tasks/task2.md', doc('done', '## Side findings\n- unused dependency `left-pad`\n'));
    write('.sdlc/42/verification/preflight.md', doc('passed', '## Side findings\n- none\n'));
    write('.sdlc/42/verification/final-report-1.md', doc('passed', '## Side findings\n- docs mention the old flag\n'));
    assert.deepEqual(
      status.sideFindings(root, '42').map((f) => f.source),
      ['discovery/code.md', 'tasks/task2.md', 'verification/final-report-1.md'],
    );
    const plan = doc('approved', '## Process notes\n| finding | decision | issue |\n|---|---|---|\n| lodash | issue | #50 |\n| left-pad | reject | |\n- 2026-12-09: something else\n');
    assert.equal(status.decisions(plan).length, 2);
  });

  it('runs as a CLI with the ticket from the branch', () => {
    write('.sdlc/42/discovery/code.md', doc('done', '## Side findings\n- outdated README tree\n'));
    const result = spawnSync(process.execPath, ['.claude/skills/sdlc/status.mjs', '--findings'], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^SDLC #42: stage 1 of 10 \(read the issue\)/);
    assert.match(result.stdout, /Side findings:\n- discovery\/code\.md: outdated README tree/);
    assert.match(spawnSync(process.execPath, ['.claude/skills/sdlc/status.mjs', '7'], { cwd: root, encoding: 'utf8' }).stderr, /no folder \.sdlc\/7\//);
  });
});

describe('UserPromptSubmit', () => {
  beforeEach(() => write('.sdlc/42/discovery/issue.md', doc('done')));

  it('adds the status line to the developer\'s prompts', async () => {
    assert.match(context(await event('UserPromptSubmit', { prompt: 'continue' })), /^SDLC #42: stage 2 of 10 \(code discovery\)/);
  });

  it('skips subagent notifications and non-ticket branches', async () => {
    assert.equal(await event('UserPromptSubmit', { prompt: '<task-notification>\n<task-id>a1</task-id>' }), null);
    git('switch', '-q', 'main');
    assert.equal(await event('UserPromptSubmit', { prompt: 'continue' }), null);
  });
});

describe('SessionStart', () => {
  it('reports the environment on a ticket branch before .sdlc/ exists', async () => {
    const envFile = path.join(root, 'env.sh');
    const fakeGh = path.join(root, 'fake-gh', 'gh.exe');
    write('fake-gh/gh.exe', '');
    const out = context(await event('SessionStart', { source: 'startup' }, { PATH: path.join(root, 'empty'), SDLC_GH_CANDIDATES: fakeGh, CLAUDE_ENV_FILE: envFile }));
    assert.match(out, /^- branch `feat\/42-export`, ticket 42 \(no \.sdlc\/42\/ yet\)$/m);
    assert.match(out, /^- \.sdlc\/ ignored by git: yes$/m);
    assert.match(out, /^- gh: not on PATH, found at `.+gh\.exe`; added to PATH for Bash; NOT authenticated/m);
    assert.match(out, /^- line endings: core\.autocrlf=/m);
    assert.match(out, /^- hook log: OFF: .*SDLC_HOOKS_LOG=1/m);
    assert.match(fs.readFileSync(envFile, 'utf8'), /^export PATH="\$PATH:.+fake-gh"$/m);
  });

  it('says when the hook log is on', async () => {
    write('.sdlc/42/discovery/issue.md', doc('done'));
    const out = context(await event('SessionStart', { source: 'startup' }, { SDLC_HOOKS_LOG: '1' }));
    assert.match(out, /^- hook log: on \(\.sdlc\/hook-log\.jsonl\)$/m);
  });

  it('flags a .sdlc/ that git does not ignore and adds the status line', async () => {
    write('.gitignore', '');
    write('.sdlc/42/discovery/issue.md', doc('done'));
    const out = context(await event('SessionStart', { source: 'startup' }));
    assert.match(out, /^- \.sdlc\/ ignored by git: NO/m);
    assert.match(out, /^SDLC #42: stage 2 of 10/m);
  });

  it('says nothing off a ticket branch without .sdlc/', async () => {
    git('switch', '-q', 'main');
    assert.equal(await event('SessionStart', { source: 'startup' }), null);
  });
});

describe('commit gate for side findings', () => {
  const commit = () => event('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'git commit -m "feat: export"' } });

  beforeEach(() => {
    write('.sdlc/42/verification/preflight.md', doc('passed', '## Side findings\n- docs mention the old flag\n'));
    write('.sdlc/42/verification/final-report-1.md', doc('passed', '## Side findings\nnone\n'));
    write('.sdlc/42/plan.md', doc('approved', '## Process notes\nnone\n'));
  });

  it('denies the commit while a finding has no decision', async () => {
    const out = (await commit()).hookSpecificOutput;
    assert.equal(out.permissionDecision, 'deny');
    assert.match(out.permissionDecisionReason, /1 distinct side findings[\s\S]* but 0 decision rows[\s\S]*- verification\/preflight\.md: docs mention the old flag/);
    assert.match(out.permissionDecisionReason, /SDLC_HOOKS_SKIP=side-findings/);
  });

  it('keeps unresolved findings visible despite duplicate decisions and ignores operational notes', async () => {
    write('.sdlc/42/tasks/task1.md', doc('done', '## Side findings\n- another open problem\n- [info] CRLF only\n'));
    write('.sdlc/42/plan.md', doc('approved', '## Process notes\n- another open problem | reject | none\n- another open problem | reject | none\n'));
    const out = (await commit()).hookSpecificOutput;
    assert.equal(out.permissionDecision, 'deny');
    assert.match(out.permissionDecisionReason, /docs mention the old flag/);
    assert.doesNotMatch(out.permissionDecisionReason, /CRLF|another open problem/);
  });

  it('allows it once every finding has a decision row', async () => {
    write('.sdlc/42/plan.md', doc('approved', '## Process notes\n| docs mention the old flag | issue | #51 |\n'));
    assert.equal((await commit()).hookSpecificOutput.permissionDecision, 'ask', 'only the confirmation is left');
  });

  it('checks statements, reports and staged paths before requesting approval', () => {
    write('remove me.js', 'old');
    git('add', 'remove me.js');
    git('commit', '-qm', 'fixture');
    fs.unlinkSync(path.join(root, 'remove me.js'));
    write('new file.js', 'new');
    const record = {
      scope: { head: 'old', summary: 'summary', files: ['new file.js', 'remove me.js'], issues: [] },
      observed: { commit: 'missing', push: 'missing', pr: 'missing', comment: 'missing' },
    };
    const check = () => nextAction(root, record, '42');
    const [{ id }] = status.unresolvedFindings(root, '42');
    assert.match(check().blocked[0], new RegExp(id));
    write('.sdlc/42/plan.md', doc('approved', `## Process notes\n- ${id} | reject | none\n`));
    assert.ok(check().needsApproval);
    write('other.js', 'unrelated');
    git('add', 'other.js');
    assert.match(check().blocked[0], /Unrelated staged file/);
    write('.sdlc/42/verification/final-report-2.md', doc('changes-requested'));
    assert.match(check().blocked[0], /Latest review/);
  });
});

describe('closing the issue', () => {
  it('advises cleanup only for a confirmed closed issue with the workflow label', () => {
    const check = (issue) => status.closureStatus(root, '42', issue);
    const closed = { number: 42, state: 'CLOSED', labels: [{ name: 'in-progress' }, { name: 'keep' }] };
    assert.equal(check(null), 'unknown');
    assert.equal(check(closed), 'unknown');
    write('.sdlc/42/discovery/issue.md', doc('done').replace('ticket: 42', 'ticket: 42\nworkflow_label: pre-existing'));
    assert.equal(check(closed), 'preserve');
    write('.sdlc/42/discovery/issue.md', doc('done').replace('ticket: 42', 'ticket: 42\nworkflow_label: added'));
    assert.equal(check({ ...closed, state: 'OPEN' }), 'open');
    assert.equal(check({ ...closed, number: 45 }), 'unknown');
    assert.equal(check(closed), 'check-removal-permission');
    assert.equal(check({ ...closed, labels: [{ name: 'keep' }] }), 'complete');
  });

  beforeEach(() => write('.sdlc/42/plan.md', doc('approved')));

  it('reminds to remove the in-progress label', async () => {
    const out = await event('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'gh issue close 42' } });
    assert.equal(out.hookSpecificOutput.permissionDecision, undefined);
    assert.match(out.hookSpecificOutput.additionalContext, /gh issue edit 42 --remove-label in-progress/);
  });

  it('stays quiet when the command removes it', async () => {
    assert.equal(await event('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'gh issue close 42 && gh issue edit 42 --remove-label in-progress' } }), null);
  });
});
