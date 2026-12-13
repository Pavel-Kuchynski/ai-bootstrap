import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyze, summarize } from '../profiles/sdlc/hooks/usage-report.mjs';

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
});
