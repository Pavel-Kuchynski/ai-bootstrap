import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { run } from '../profiles/sdlc/hooks/sdlc-hook.mjs';
import { commands, gitCall } from '../profiles/sdlc/hooks/lib/shell.mjs';

const SCRIPT = path.resolve('profiles/sdlc/hooks/sdlc-hook.mjs');
let root;

const git = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root, encoding: 'utf8' });
const write = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const doc = (status, body = '') => `---\nticket: 42\nstatus: ${status}\n---\n\n${body}`;
const env = () => ({ CLAUDE_PROJECT_DIR: root });

// The decision for one tool call: 'deny', 'ask' or null, plus the reason.
function decide(tool_name, tool_input, extra = {}) {
  const out = run('PreToolUse', { cwd: root, tool_name, tool_input, ...extra }, env());
  return { decision: out?.hookSpecificOutput.permissionDecision ?? null, reason: out?.hookSpecificOutput.permissionDecisionReason ?? '' };
}
const bash = (command, agent_type) => decide('Bash', { command }, agent_type ? { agent_type } : {});
const edit = (rel, old_string, new_string, agent_type) => decide('Edit', { file_path: path.join(root, rel), old_string, new_string }, agent_type ? { agent_type } : {});
const writeTool = (rel, content, agent_type) => decide('Write', { file_path: path.join(root, rel), content }, agent_type ? { agent_type } : {});

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-hooks-'));
  git('init', '-q', '-b', 'main');
  git('commit', '-q', '--allow-empty', '-m', 'init');
  git('switch', '-q', '-c', 'feat/42-export');
  write('.sdlc/42/plan.md', doc('approved', '## Acceptance criteria\n- [ ] export works\n- [ ] dashboard shows it (post-deploy)\n'));
  write('.sdlc/42/tasks/task1.md', doc('in-progress', '## Result\n'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('sdlc hook: scope', () => {
  it('does nothing without a .sdlc/ folder', () => {
    fs.rmSync(path.join(root, '.sdlc'), { recursive: true });
    assert.equal(bash('git commit -m x').decision, null);
    assert.equal(writeTool('src/a.js', 'x', 'sdlc-reviewer').decision, null);
  });

  it('does nothing with SDLC_HOOKS=off', () => {
    assert.equal(run('PreToolUse', { cwd: root, tool_name: 'Bash', tool_input: { command: 'git commit -m x' } }, { ...env(), SDLC_HOOKS: 'off' }), null);
  });

  it('ignores ticket gates off a ticket branch', () => {
    git('switch', '-q', 'main');
    assert.equal(bash('git add -A').decision, null);
  });

  it('never fails the tool call on bad input', () => {
    const result = spawnSync(process.execPath, [SCRIPT, 'PreToolUse'], { input: 'not json', encoding: 'utf8' });
    assert.equal(result.status, 0);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /ai-bootstrap sdlc hook/);
  });

  it('answers as a PreToolUse hook on stdout', () => {
    const input = JSON.stringify({ cwd: root, tool_name: 'Bash', tool_input: { command: 'git stash' }, agent_type: 'sdlc-implementer' });
    const result = spawnSync(process.execPath, [SCRIPT, 'PreToolUse'], { input, encoding: 'utf8', env: { ...process.env, ...env() } });
    const out = JSON.parse(result.stdout).hookSpecificOutput;
    assert.equal(out.hookEventName, 'PreToolUse');
    assert.equal(out.permissionDecision, 'deny');
    assert.match(out.permissionDecisionReason, /SDLC_HOOKS=off/);
  });
});

describe('sdlc hook: git state in subagents', () => {
  for (const command of ['git checkout main', 'git -C . switch main', 'git stash', 'git commit -m x', 'cd a && git reset --hard', '"C:\\Program Files\\Git\\cmd\\git.exe" push']) {
    it(`denies \`${command}\` in an sdlc subagent`, () => assert.equal(bash(command, 'sdlc-implementer').decision, 'deny'));
  }
  for (const command of ['git status', 'git diff --stat', 'git stash list', 'git -c core.autocrlf=false worktree add tmp HEAD', 'echo "git commit"']) {
    it(`allows \`${command}\` in an sdlc subagent`, () => assert.equal(bash(command, 'sdlc-verifier').decision, null));
  }
  it('leaves other agents alone', () => assert.equal(bash('git checkout -- a.js', 'Explore').decision, null));
});

describe('sdlc hook: ship gate', () => {
  it('denies commit, push and PR before preflight and review pass', () => {
    for (const command of ['git add src/a.js && git commit -m x', 'git push -u origin feat/42-export', 'gh pr create --fill']) {
      const { decision, reason } = bash(command);
      assert.equal(decision, 'deny', command);
      assert.match(reason, /preflight\.md is missing; there is no review report/);
    }
  });

  it('uses the latest review report', () => {
    write('.sdlc/42/verification/preflight.md', doc('passed'));
    write('.sdlc/42/verification/final-report-1.md', doc('passed'));
    write('.sdlc/42/verification/final-report-2.md', doc('changes-requested'));
    assert.match(bash('git commit -m x').reason, /final-report-2\.md is changes-requested/);
    write('.sdlc/42/verification/final-report-3.md', doc('passed'));
    assert.equal(bash('git commit -m x').decision, null);
  });
});

describe('sdlc hook: staging', () => {
  for (const command of ['git add -A', 'git add .', 'git add --all src', 'git add -u', 'git commit -am x', 'git add .sdlc/42/plan.md', 'git add -f .sdlc']) {
    it(`denies \`${command}\``, () => assert.equal(bash(command).decision, 'deny'));
  }
  it('allows naming the files', () => assert.equal(bash('git add src/a.js test/a.test.js').decision, null));
});

describe('sdlc hook: public exposure', () => {
  beforeEach(() => {
    write('.sdlc/42/verification/preflight.md', doc('passed'));
    write('.sdlc/42/verification/final-report-1.md', doc('passed'));
  });

  it('asks when a commit message holds an account ID or an ARN', () => {
    const { decision, reason } = bash('git commit -m "attach the role arn:aws:iam::123456789012:role/x"');
    assert.equal(decision, 'ask');
    assert.match(reason, /12-digit account ID, an AWS ARN/);
  });

  it('reads a --body-file', () => {
    write('body.md', 'Route: 10.0.12.7');
    assert.match(bash('gh pr create --title t --body-file body.md').reason, /private IP address/);
  });

  it('lets a clean text through', () => assert.equal(bash('gh issue comment 42 --body "PR: https://github.com/o/r/pull/7"').decision, null));
});

describe('sdlc hook: artifact ownership', () => {
  it('lets only the verifier write preflight.md', () => {
    assert.equal(writeTool('.sdlc/42/verification/preflight.md', doc('passed')).decision, 'deny');
    assert.equal(writeTool('.sdlc/42/verification/preflight.md', doc('passed'), 'sdlc-verifier').decision, null);
  });

  it('lets only the explorer write code.md', () => {
    assert.match(writeTool('.sdlc/42/discovery/code.md', 'x', 'sdlc-implementer').reason, /written only by sdlc-explorer/);
    assert.equal(writeTool('.sdlc/42/discovery/code.md', 'x', 'sdlc-explorer').decision, null);
  });

  it('lets the orchestrator only add rejected marks to a review report', () => {
    write('.sdlc/42/verification/final-report-1.md', doc('changes-requested', '### R1-1 [major] `a.js:1`\nBad.\n'));
    assert.equal(edit('.sdlc/42/verification/final-report-1.md', 'Bad.', 'Bad.\nrejected: out of scope').decision, null);
    assert.equal(edit('.sdlc/42/verification/final-report-1.md', '[major]', '[minor]').decision, 'deny');
    assert.equal(edit('.sdlc/42/verification/final-report-1.md', 'Bad.', 'Fine.', 'sdlc-reviewer').decision, null);
  });

  it('keeps the implementer out of the task frontmatter', () => {
    assert.equal(edit('.sdlc/42/tasks/task1.md', '## Result\n', '## Result\nDone.\n', 'sdlc-implementer').decision, null);
    assert.match(edit('.sdlc/42/tasks/task1.md', 'status: in-progress', 'status: done', 'sdlc-implementer').reason, /set by the orchestrator/);
    assert.equal(edit('.sdlc/42/tasks/task1.md', 'status: in-progress', 'status: done').decision, null);
  });

  it('lets the verifier tick only pre-deploy checkboxes in plan.md', () => {
    assert.equal(edit('.sdlc/42/plan.md', '- [ ] export works', '- [x] export works', 'sdlc-verifier').decision, null);
    assert.equal(edit('.sdlc/42/plan.md', '- [ ] export works', '- [x] export works fast', 'sdlc-verifier').decision, 'deny');
    assert.match(edit('.sdlc/42/plan.md', '- [ ] dashboard', '- [x] dashboard', 'sdlc-verifier').reason, /sdlc-postdeploy/);
    assert.equal(writeTool('.sdlc/42/plan.md', 'new plan', 'sdlc-verifier').decision, 'deny');
  });

  it('keeps the reviewer and the explorer out of the code', () => {
    write('src/a.js', 'x');
    assert.equal(edit('src/a.js', 'x', 'y', 'sdlc-reviewer').decision, 'deny');
    assert.equal(writeTool('src/new.js', 'x', 'sdlc-explorer').decision, 'deny');
    assert.equal(edit('src/a.js', 'x', 'y', 'sdlc-implementer').decision, null);
  });

  it('lets the verifier create a temporary file but not edit code', () => {
    write('src/a.js', 'x');
    assert.equal(writeTool('src/tmp-bad-format.js', 'x', 'sdlc-verifier').decision, null);
    assert.equal(edit('src/a.js', 'x', 'y', 'sdlc-verifier').decision, 'deny');
  });

  it('allows anything under tmp/', () => assert.equal(writeTool('.sdlc/42/tmp/x.png', 'x', 'sdlc-reviewer').decision, null));
});

describe('sdlc hook: tasks before approval', () => {
  it('denies a new task while the plan is a draft', () => {
    write('.sdlc/42/plan.md', doc('draft'));
    assert.match(writeTool('.sdlc/42/tasks/task2.md', doc('todo')).reason, /plan\.md is draft/);
    assert.equal(edit('.sdlc/42/tasks/task1.md', '## Result\n', '## Result\nx\n').decision, null, 'existing tasks stay editable');
  });

  it('allows it once the plan is approved', () => assert.equal(writeTool('.sdlc/42/tasks/task2.md', doc('todo')).decision, null));
});

describe('sdlc hook: launching subagents', () => {
  const launch = (input) => decide('Agent', { description: 'd', prompt: 'Ticket folder .sdlc/42/, task 1.', ...input });

  it('allows a launch on the ticket branch', () => assert.equal(launch({ subagent_type: 'sdlc-implementer' }).decision, null));

  it('denies a model override', () => assert.match(launch({ subagent_type: 'sdlc-verifier', model: 'opus' }).reason, /do not override the model/));

  it('denies a launch off the ticket branch', () => {
    git('switch', '-q', 'main');
    assert.match(launch({ subagent_type: 'sdlc-implementer' }).reason, /not on a ticket branch/);
  });

  it('denies a brief for another ticket', () => {
    assert.match(launch({ subagent_type: 'sdlc-reviewer', prompt: 'Review .sdlc/41/, report 2.' }).reason, /brief is for ticket 41/);
  });

  it('leaves other subagents alone', () => {
    git('switch', '-q', 'main');
    assert.equal(launch({ subagent_type: 'Explore', model: 'haiku' }).decision, null);
  });
});

describe('shell parsing', () => {
  it('splits compound commands outside quotes', () => {
    assert.deepEqual(commands('git add a && git commit -m "a && b"; echo x | wc'), [['git', 'add', 'a'], ['git', 'commit', '-m', 'a && b'], ['echo', 'x'], ['wc']]);
  });

  it('skips git global options and env prefixes', () => {
    assert.deepEqual(gitCall(commands('GIT_PAGER=cat git -c a=b -C sub --no-pager log -1')[0]), { sub: 'log', args: ['-1'] });
  });

  it('reads PowerShell call-operator commands', () => {
    assert.deepEqual(gitCall(commands('& "C:\\Program Files\\Git\\cmd\\git.exe" push')[0]), { sub: 'push', args: [] });
  });
});
