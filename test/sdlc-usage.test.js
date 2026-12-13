import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { analyze, summarize } from '../profiles/sdlc/hooks/usage-report.mjs';

const script = fileURLToPath(new URL('../profiles/sdlc/hooks/usage-report.mjs', import.meta.url));
const user = (content, uuid) => ({ type: 'user', uuid, message: { content } });
const turn = (id, content = []) => ({
  type: 'assistant', message: { id, model: 'test', usage: { input_tokens: 10, output_tokens: 2 }, content },
});
const text = (text) => ({ type: 'text', text });
const result = (tool_use_id, content) => ({ type: 'tool_result', tool_use_id, content });

function report(t, main, subs = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-usage-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = Object.entries({ main, ...subs }).map(([name, records]) => {
    const file = path.join(dir, name + '.jsonl');
    if (records) fs.writeFileSync(file, records.map((r) => JSON.stringify(r)).join('\r\n') + '\r\n{"partial"');
    return file;
  });
  return execFileSync(process.execPath, [script, ...files], { encoding: 'utf8' });
}

describe('usage report', () => {
  it('deduplicates streaming records, takes final output, and attributes the next turn to the skill', () => {
    const row = (id, output, content = []) => JSON.stringify({ type: 'assistant', message: { id, model: 'test', usage: { input_tokens: 10, output_tokens: output, cache_read_input_tokens: 100 }, content } });
    const transcript = [row('a', 1, [{ type: 'tool_use', name: 'Skill', input: { skill: 'sdlc-plan' } }]), row('a', 7), row('b', 2)].join('\n');
    const rows = summarize(analyze(transcript));
    assert.equal(rows.length, 2);
    assert.equal(rows[0].stage, '(start)');
    assert.equal(rows[0].output, 7);
    assert.equal(rows[0].units, 55);
    assert.equal(rows[1].stage, 'sdlc-plan');
  });

  it('attributes the coordinator and worker from an SDLC stage brief', () => {
    const assistant = (id, content = []) => JSON.stringify({ type: 'assistant', message: { id, usage: { input_tokens: 1 }, content } });
    const prompt = 'SDLC skill: sdlc-review\nReview ticket 42.';
    const launch = { type: 'tool_use', name: 'Agent', input: { subagent_type: 'sdlc-stage', prompt } };
    const coordinator = [assistant('a', [launch]), assistant('b')].join('\n');
    assert.deepEqual(analyze(coordinator).map((message) => message.stage), ['(start)', 'sdlc-review']);
    for (const content of [prompt, [{ type: 'text', text: prompt }]]) {
      const worker = [JSON.stringify({ type: 'user', message: { content } }), assistant('c')].join('\r\n');
      assert.equal(analyze(worker, 'sub:review')[0].stage, 'sdlc-review');
    }
  });

  it('counts serialized deliveries separately, including wrappers and escaping, without changing usage', (t) => {
    const direct = '<agent-message from="a1">private "quote"\n📄</agent-message>';
    const prefixed = 'Another Claude session sent a message:\n' + direct;
    const notification = '<task-notification>' + direct + '</task-notification>';
    const tool = result('read', [text(direct)]);
    const delivery = user(prefixed, 'delivery');
    const out = report(t, [
      turn('m', [text(direct)]), turn('m'), delivery, delivery,
      user([text(direct), text(notification), tool]), user([tool]),
      user('Example: ' + direct), user([text('ordinary user text')]),
    ], { 'agent-a1': [turn('m'), user(direct)] });
    const size = (value) => JSON.stringify(value).length;
    const lines = out.split('\n');
    assert.ok(lines.includes('main | incoming agent messages | 2 | ' + (size(prefixed) + size(direct))));
    assert.ok(lines.includes('main | task notifications | 1 | ' + size(notification)));
    assert.ok(lines.includes('main | tool results | 1 | ' + size(tool)));
    assert.ok(lines.includes('subagents | incoming agent messages | 1 | ' + size(direct)));
    assert.match(out, /main total: 20 estimated units\nsubagents total: 20 estimated units/);
    assert.doesNotMatch(out, /private|quote|incomplete/);
  });

  it('counts distinct handback attempts once per agent and once per reason across snapshots', (t) => {
    const launch = { type: 'tool_use', name: 'Agent', id: 'launch', input: { subagent_type: 'sdlc-explorer' } };
    const main = [turn('m', [launch]), turn('m', [launch]),
      { ...user([result('launch', 'ok')]), toolUseResult: { agentId: 'a1' } }];
    const body = 'PreToolUse:SubagentHandback hook error: SDLC hook:\n' +
      '- 2 "Places to change" items have no path:line PRIVATE\n- no suite line PRIVATE\n- no suite line PRIVATE';
    const failure = (id, content) => user([{ ...result(id, content), is_error: true }]);
    const first = failure('try1', [text(body)]);
    const out = report(t, main, {
      worker: [{ ...turn('a'), agentId: 'a1' }, first, { ...first, uuid: 'snapshot' },
        failure('try2', 'PreToolUse:SubagentHandback hook error:\n- .sdlc/42/discovery/code.md:9 unreadable "Test suites" entry. PRIVATE\n- .sdlc/42/discovery/code.md:17 "Places to change" item has no `path:line`. PRIVATE'),
        user([result('try3', body)]), failure('edit', 'PreToolUse:Edit hook error: PRIVATE')],
      snapshot: [{ ...turn('b'), agentId: 'a1' }, first],
      'agent-a2': [turn('c'), failure('try1', 'PreToolUse:SubagentHandback hook error:\n- PRIVATE')],
    });
    assert.match(out, /Subagent log coverage: 1\/1/);
    assert.match(out, /Rejected handoffs observed: 3\n/);
    assert.match(out, /^sdlc-explorer \| 2 \| 40 \| 2$/m);
    assert.match(out, /^a1 \| sdlc-explorer \| missing file locations \| 2$/m);
    assert.match(out, /^a1 \| sdlc-explorer \| unreadable test-suite map \| 2$/m);
    assert.match(out, /^a2 \| unknown \| other hook rejection \| 1$/m);
    assert.doesNotMatch(out, /PRIVATE/);
  });

  it('flags missing, unreadable and empty logs without losing the measured totals', (t) => {
    const launch = (id) => ({ type: 'tool_use', name: 'Agent', id });
    const main = [
      turn('m', [launch('one'), launch('two'), launch('two'), launch('failed')]),
      user([result('one', 'agentId: a1 (resume)')]),
      user([{ ...result('failed', 'denied'), is_error: true }]),
      user('<agent-message from="a2">private</agent-message>'),
    ];
    const out = report(t, main, { unrelated: [turn('a')], empty: [], unreadable: null });
    assert.match(out, /Subagent log coverage: incomplete .*missing logs for a1, a2/);
    assert.match(out, /1 Agent\/Task launches without a transcript ID/);
    assert.match(out, /1 unreadable subagent files/);
    assert.match(out, /1 subagent files without assistant usage/);
    assert.match(out, /subagents total: 20 estimated units/);
    assert.match(report(t, main), /Subagent log coverage: incomplete/);
    assert.match(report(t, [user('<agent-message>private</agent-message>')]), /Subagent log coverage: incomplete/);
  });

  it('supports legacy Task results, stop attachments and logs without activity markers', (t) => {
    const task = { type: 'tool_use', name: 'Task', id: 'task', input: { subagent_type: 'sdlc-verifier' } };
    const stop = { type: 'attachment', attachment: {
      type: 'hook_blocking_error', hookEvent: 'SubagentStop', toolUseID: 'stop',
      blockingError: { blockingError: 'SDLC hook:\n- passed with unchecked items in PRIVATE' },
    } };
    const out = report(t, [turn('m', [task]), user([result('task', [text('agentId: a1')])])], {
      'agent-a1': [turn('a'), stop, stop, { ...stop, attachment: { ...stop.attachment, hookEvent: 'Stop' } }],
    });
    assert.match(out, /Subagent log coverage: 1\/1/);
    assert.match(out, /Rejected handoffs observed: 1/);
    assert.match(out, /^a1 \| sdlc-verifier \| unchecked checklist items \| 1$/m);
    assert.doesNotMatch(out, /PRIVATE/);
    const legacy = report(t, [turn('m'), null, user('ordinary')]);
    assert.match(legacy, /main \| \(start\) \| test \| 1 \| 10 \| 2 \| 0 \| 0 \| 0 \| 20/);
    assert.match(legacy, /main \| incoming agent messages \| 0 \| 0/);
    assert.match(legacy, /Subagent log coverage: no launches identified/);
    assert.match(legacy, /Rejected handoffs observed: 0/);
  });
});
