#!/usr/bin/env node
// Analyze copies of Claude JSONL transcripts: first is main, remaining files are subagents.
// Units are relative estimates, not prices. Never changes a transcript.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function skillFromBrief(brief) {
  return typeof brief === 'string' ? brief.match(/^SDLC skill:[ \t]+(sdlc-[a-z][a-z-]*|commit-message|pull-request)[ \t]*$/m)?.[1] : undefined;
}

export function analyze(text, scope = 'main') {
  const messages = new Map();
  let stage = '(start)';
  for (const line of text.split(/\r?\n/)) {
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    const msg = row.message;
    const blocks = Array.isArray(msg?.content) ? msg.content : [];
    if (row.type === 'user' && scope !== 'main') {
      const brief = typeof msg?.content === 'string' ? msg.content : blocks.filter((block) => block.type === 'text').map((block) => block.text).join('\n');
      stage = skillFromBrief(brief) ?? stage;
    }
    if (row.type !== 'assistant') continue;
    const id = msg?.id ?? row.requestId;
    if (id && msg?.usage) {
      const entry = messages.get(id);
      if (!entry) {
        messages.set(id, { scope, stage, model: msg.model ?? 'unknown', usage: msg.usage });
      } else {
        // Streaming records can repeat a message: the final output count is authoritative.
        entry.usage = { ...entry.usage, output_tokens: msg.usage.output_tokens ?? entry.usage.output_tokens };
      }
    }
    for (const block of blocks) {
      if (block.type !== 'tool_use') continue;
      if (block.name === 'Skill' && block.input?.skill) stage = block.input.skill;
      if (scope === 'main' && ['Agent', 'Task'].includes(block.name)) stage = skillFromBrief(block.input?.prompt) ?? stage;
    }
  }
  return [...messages.values()];
}

export function summarize(messages) {
  const rows = new Map();
  for (const { scope, stage, model, usage: u } of messages) {
    const key = `${scope}\t${stage}\t${model}`;
    const a = rows.get(key) ?? { scope, stage, model, turns: 0, input: 0, output: 0, read: 0, w5m: 0, w1h: 0 };
    const w1 = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
    a.turns++; a.input += u.input_tokens ?? 0; a.output += u.output_tokens ?? 0;
    a.read += u.cache_read_input_tokens ?? 0; a.w1h += w1;
    a.w5m += u.cache_creation?.ephemeral_5m_input_tokens ?? Math.max(0, (u.cache_creation_input_tokens ?? 0) - w1);
    rows.set(key, a);
  }
  return [...rows.values()].map((a) => ({ ...a, units: a.input + 5 * a.output + 0.1 * a.read + 1.25 * a.w5m + 2 * a.w1h }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('usage: node usage-report.mjs <main.jsonl> [subagent.jsonl ...] (use copies of transcripts)');
    process.exitCode = 2;
  } else {
    try {
      const messages = files.flatMap((file, i) => analyze(fs.readFileSync(file, 'utf8'), i ? `sub:${path.basename(file)}` : 'main'));
      const rows = summarize(messages).sort((a, b) => b.units - a.units);
      console.log('scope | stage | model | turns | input | output | cache read | cache 5m | cache 1h | estimated units');
      for (const a of rows) console.log(`${a.scope} | ${a.stage} | ${a.model} | ${a.turns} | ${a.input} | ${a.output} | ${a.read} | ${a.w5m} | ${a.w1h} | ${Math.round(a.units)}`);
      for (const scope of ['main', 'subagents']) console.log(`${scope} total: ${Math.round(rows.filter((a) => scope === 'main' ? a.scope === 'main' : a.scope !== 'main').reduce((sum, a) => sum + a.units, 0))} estimated units`);
    } catch (error) { console.error(`usage-report: ${error.message}`); process.exitCode = 1; }
  }
}
