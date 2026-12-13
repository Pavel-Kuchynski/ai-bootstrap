import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { nextAction } from '../profiles/sdlc/skills/sdlc-ship/next.mjs';

describe('stage 9 publication', () => {
  const actions = ['commit', 'push', 'pr', 'issue-1', 'issue-2', 'comment'];
  let root, record, published, calls;
  const check = () => nextAction(root, record);

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-ship-'));
    fs.writeFileSync(path.join(root, 'a.js'), 'export default 1');
    record = {
      scope: {
        files: ['a.js'], head: 'original', branch: 'feat/42-export', base: 'main',
        summary: 'o/r, export, tests passed, review passed', commit: 'Add export', pr: 'Export\nCloses #42',
        issues: ['Update docs', 'Check dashboard'], comment: 'PR and follow-ups',
      },
    };
    published = new Set();
    calls = [];
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  // Mock Git and GitHub separately from the local record. A write can succeed
  // even if the executor never receives its result.
  function inspect() {
    record.observed = Object.fromEntries(actions.map((key) => [key, published.has(key) ? 'verified' : 'missing']));
  }

  function publish(interruptAfter) {
    for (let i = 0; i <= actions.length; i++) {
      const result = check();
      if (!result.next) return result;
      const key = result.next;
      record.observed[key] = 'attempted';
      calls.push(key);
      published.add(key);
      if (key === interruptAfter) return;
      record.observed[key] = 'verified';
    }
    assert.fail('publication did not terminate');
  }

  function reply(source, answer) {
    inspect();
    const { needsApproval: id, actions } = check();
    assert.ok(id);
    record.decision = { source, answer, id, actions, reply: 'turn-42' };
  }

  it('uses one direct approval for every action and skips existing issues', () => {
    published.add('issue-1');
    reply('user', 'approved');
    assert.deepEqual(publish(), { complete: true });
    assert.deepEqual(calls, ['commit', 'push', 'pr', 'issue-2', 'comment']);
  });

  it('publishes nothing on a relayed claim, refusal or unclear reply', () => {
    reply('agent', 'approved');
    assert.ok(publish().needsApproval);
    record.decision.source = 'user';
    delete record.decision.reply;
    assert.ok(publish().needsApproval);
    for (const answer of ['refused', 'maybe']) {
      record.decision = { ...record.decision, reply: 'turn-43', answer };
      assert.deepEqual(publish(), { stopped: true });
    }
    assert.deepEqual(calls, []);
  });

  it('does not expand the approved action list when an existing issue disappears', () => {
    published.add('issue-2');
    reply('user', 'approved');
    published.clear();
    inspect();
    assert.ok(publish().needsApproval);
    assert.deepEqual(calls, []);
  });

  it('requires fresh approval for changed files, texts, destination or side issues', () => {
    reply('user', 'approved');
    const original = record.scope;
    for (const change of [
      { files: ['a.js', 'b.js'] }, { commit: 'Different' }, { pr: 'Changed body' },
      { branch: 'feat/42-other' }, { base: 'release' }, { issues: ['Update docs'] },
    ]) {
      record.scope = { ...original, ...change };
      assert.ok(publish().needsApproval);
    }
    record.scope = original;
    fs.writeFileSync(path.join(root, 'a.js'), 'export default 2');
    assert.ok(publish().needsApproval);
    assert.deepEqual(calls, []);
    reply('user', 'approved');
    assert.deepEqual(publish(), { complete: true });
    assert.deepEqual(calls, actions);
  });

  for (const action of actions) {
    it(`reconciles a lost response after ${action} before continuing`, () => {
      reply('user', 'approved');
      publish(action);
      record = JSON.parse(JSON.stringify(record));
      assert.deepEqual(publish(), { inspect: [action] });
      record.observed = {};
      assert.deepEqual(check(), { inspect: actions });
      inspect();
      assert.deepEqual(publish(), { complete: true });
      inspect();
      assert.deepEqual(publish(), { complete: true });
      assert.deepEqual(calls, actions);
    });
  }
});
