#!/usr/bin/env node
// Analyze copies of Claude JSONL transcripts: first is main, remaining files are subagents.
// Units are relative estimates, not prices. Never changes a transcript.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function skillFromBrief(brief) {
  return typeof brief === 'string' ? brief.match(/^SDLC skill:[ \t]+(sdlc-[a-z][a-z-]*|commit-message|pull-request)[ \t]*$/m)?.[1] : undefined;
}

function* transcriptRows(text) {
  for (const line of text.split(/\r?\n/)) {
    try {
      const row = JSON.parse(line);
      if (row && typeof row === 'object') yield row;
    } catch { /* Skip incomplete JSONL records. */ }
  }
}

export function analyze(text, scope = 'main') {
  return readMessages(text, scope);
}

// The CLI observes activity during the same pass. Stop hooks only need token usage.
function readMessages(text, scope, observe) {
  const messages = new Map();
  let stage = '(start)';
  for (const row of transcriptRows(text)) {
    observe?.(row);
    const msg = row.message;
    const blocks = Array.isArray(msg?.content) ? msg.content : [];
    if (row.type === 'user' && scope !== 'main') {
      const brief = textContent(msg?.content);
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
      if (block?.type !== 'tool_use') continue;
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

const TRAFFIC = ['incoming agent messages', 'tool results', 'task notifications'];
// Only these labels reach the report. Hook diagnostics can contain private file excerpts.
const REJECTION_REASONS = [
  [/\bPlaces to change\b.*\b(?:no|without)\b/, 'missing file locations'],
  [/\bno suite line|^code\.md lacks.*"Test suites"|unreadable "Test suites" entry/, 'unreadable test-suite map'],
  [/\bunchecked (?:items|pre-deploy criteri(?:a|on))\b|no readable acceptance checklist/, 'unchecked checklist items'],
  [/^"Rules applied" does not match/, 'rules evidence mismatch'],
  [/^"Test runs" claims runs/, 'test ledger mismatch'],
  [/^no run is recorded|^the task adds a test/, 'missing test runs'],
  [/^the files you changed are covered by suites/, 'missing or stale suite runs'],
  [/^the "Result" section/, 'missing task result'],
  [/was not (?:re)?written/, 'missing or stale artifact'],
  [/\blacks the sections\b/, 'missing artifact sections'],
  [/\bfrontmatter\b|\bhas `status: /, 'invalid artifact metadata'],
  [/\bcode map\b|\bmap\.md\b|repomap\.mjs stamp/i, 'incomplete repository map'],
  [/"Side findings" has|^"Side findings"/, 'too many side findings'],
  [/\bcritical or major comments?\b/, 'inconsistent review status'],
];

function rejectionReasons(body) {
  const reasons = new Set();
  for (const match of body.matchAll(/^- (?!Found in task \d+ Result:)(.+)/gm)) {
    reasons.add(REJECTION_REASONS.find(([pattern]) => pattern.test(match[1]))?.[1] ?? 'other hook rejection');
  }
  if (!reasons.size) reasons.add('other hook rejection');
  return reasons;
}

function identifier(value) {
  return typeof value === 'string' && /^[\w-]+$/.test(value) ? value : undefined;
}

function textContent(content) {
  if (typeof content === 'string') return content;
  return Array.isArray(content)
    ? content.filter((block) => block?.type === 'text').map((block) => block.text).join('\n')
    : '';
}

function measureTranscript(text, scope) {
  const traffic = Object.fromEntries(TRAFFIC.map((kind) => [kind, { count: 0, characters: 0 }]));
  const launches = new Map();
  const senders = new Set();
  const rejections = new Map();
  const seenRows = new Set();
  const seenResults = new Set();
  let id;
  let role;

  function count(kind, value) {
    traffic[kind].count++;
    traffic[kind].characters += JSON.stringify(value).length;
  }
  function reject(body, key) {
    if (typeof body !== 'string' || rejections.has(key)) return;
    role ??= body.match(/\bSDLC_HOOKS_SKIP=(sdlc-(?:explorer|implementer|verifier|reviewer))-stop\b/)?.[1];
    rejections.set(key, rejectionReasons(body));
  }

  function recordResult(block, row) {
    const toolId = block.tool_use_id;
    if (toolId && seenResults.has(toolId)) return;
    if (toolId) seenResults.add(toolId);
    count('tool results', block);
    const launch = launches.get(toolId);
    if (block.is_error) {
      if (launch) launch.failed = true;
      const body = textContent(block.content);
      if (/^PreToolUse:SubagentHandback hook error:/.test(body)) reject(body, toolId || row.uuid || block);
    } else if (launch) {
      launch.id = identifier(row.toolUseResult?.agentId)
        ?? textContent(block.content).match(/^agentId:[ \t]+([\w-]+)\b/m)?.[1];
    }
  }

  function recordText(value) {
    if (typeof value !== 'string') return;
    const wrapper = value.match(/^\s*(?:Another Claude session sent a message:\s*)?<agent-message(?=\s|>)([^>]*)>/);
    if (wrapper) {
      count('incoming agent messages', value);
      // A truncated main transcript can retain deliveries after losing the launch.
      const sender = wrapper[1].match(/\bfrom="([\w-]+)"/)?.[1];
      if (scope === 'main' && sender) senders.add(sender);
    } else if (/^\s*<task-notification>/.test(value)) {
      count('task notifications', value);
    }
  }

  const messages = readMessages(text, scope, (row) => {
    id ??= identifier(row.agentId);
    const content = row.message?.content;
    if (row.type === 'assistant' && Array.isArray(content)) {
      for (const block of content) {
        if (block?.type === 'tool_use' && ['Agent', 'Task'].includes(block.name)) {
          const key = block.id ?? row.uuid ?? block;
          if (!launches.has(key)) launches.set(key, { role: identifier(block.input?.subagent_type) });
        }
      }
    }

    if (row.type !== 'user' && row.type !== 'attachment') return;
    if (row.uuid && seenRows.has(row.uuid)) return;
    if (row.uuid) seenRows.add(row.uuid);
    if (row.type === 'attachment') {
      const attachment = row.attachment;
      if (attachment?.type === 'hook_blocking_error' && attachment.hookEvent === 'SubagentStop') {
        const body = attachment.blockingError?.blockingError ?? attachment.blockingError;
        reject(body, attachment.toolUseID || row.uuid || row);
      }
    } else if (Array.isArray(content)) {
      for (const block of content) {
        if (block?.type === 'text') recordText(block.text);
        if (block?.type === 'tool_result') recordResult(block, row);
      }
    } else {
      recordText(content);
    }
  });
  id ??= scope.match(/^sub:agent-([\w-]+)\.jsonl$/)?.[1];
  return { scope, id, role, rows: summarize(messages), traffic, launches, senders, rejections };
}

function activityLines(transcripts, unreadable) {
  const scopes = [['main', [transcripts[0]]], ['subagents', transcripts.slice(1)]];
  const lines = ['', 'scope | transcript activity | count | serialized characters'];
  for (const [scope, logs] of scopes) {
    for (const kind of TRAFFIC) {
      const count = logs.reduce((sum, log) => sum + log.traffic[kind].count, 0);
      const characters = logs.reduce((sum, log) => sum + log.traffic[kind].characters, 0);
      lines.push(`${scope} | ${kind} | ${count} | ${characters}`);
    }
  }

  const roles = new Map();
  let unidentified = 0;
  for (const { launches } of transcripts) {
    for (const launch of launches.values()) {
      if (launch.failed) continue;
      if (launch.id) roles.set(launch.id, launch.role ?? roles.get(launch.id));
      else unidentified++;
    }
  }
  const expected = new Set([...roles.keys(), ...transcripts[0].senders]);
  const supplied = new Set(transcripts.slice(1).filter((log) => log.rows.length).map((log) => log.id));
  const missing = [...expected].filter((id) => !supplied.has(id));
  const empty = transcripts.slice(1).filter((log) => !log.rows.length).length;
  const gaps = [];
  if (!expected.size && !unidentified && transcripts.length === 1 && transcripts[0].traffic['incoming agent messages'].count) {
    gaps.push('incoming agent messages without subagent logs');
  }
  if (missing.length) gaps.push(`missing logs for ${missing.join(', ')}`);
  if (unidentified) gaps.push(`${unidentified} Agent/Task launches without a transcript ID`);
  if (unreadable) gaps.push(`${unreadable} unreadable subagent files`);
  if (empty) gaps.push(`${empty} subagent files without assistant usage`);
  if (gaps.length) lines.push(`Subagent log coverage: incomplete (${gaps.join('; ')})`);
  else if (expected.size) lines.push(`Subagent log coverage: ${expected.size}/${expected.size} identified logs supplied`);
  else lines.push('Subagent log coverage: no launches identified');

  return [...lines, ...handoffLines(transcripts, roles)];
}

function handoffLines(transcripts, roles) {
  let attempts = 0;
  const byRole = new Map();
  const byAgentAndReason = new Map();
  const seenAttempts = new Map();
  for (const { scope, id, role, rows, rejections } of transcripts) {
    const agent = id ?? scope;
    const name = roles.get(id) ?? role ?? 'unknown';
    const totals = byRole.get(name) ?? { turns: 0, units: 0, rejected: 0 };
    if (scope !== 'main') {
      for (const row of rows) {
        totals.turns += row.turns;
        totals.units += row.units;
      }
      byRole.set(name, totals);
    }
    const seen = seenAttempts.get(agent) ?? new Set();
    seenAttempts.set(agent, seen);
    for (const [key, reasons] of rejections) {
      if (seen.has(key)) continue;
      seen.add(key);
      attempts++;
      if (scope !== 'main') totals.rejected++;
      for (const reason of reasons) {
        const label = `${agent} | ${name} | ${reason}`;
        byAgentAndReason.set(label, (byAgentAndReason.get(label) ?? 0) + 1);
      }
    }
  }
  const lines = [];
  if (byRole.size) {
    lines.push('', 'subagent role | turns | estimated units | rejected handoffs');
    for (const [role, totals] of [...byRole].sort((a, b) => b[1].units - a[1].units)) {
      lines.push(`${role} | ${totals.turns} | ${Math.round(totals.units)} | ${totals.rejected}`);
    }
  }
  lines.push('', `Rejected handoffs observed: ${attempts}`, 'agent | role | reason | attempts');
  for (const [label, count] of [...byAgentAndReason].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(`${label} | ${count}`);
  }
  return lines;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('usage: node usage-report.mjs <main.jsonl> [subagent.jsonl ...] (use copies of transcripts)');
    process.exitCode = 2;
  } else {
    try {
      let unreadable = 0;
      const transcripts = [];
      for (const [i, file] of files.entries()) {
        let text;
        try {
          text = fs.readFileSync(file, 'utf8');
        } catch (error) {
          if (!i) throw error;
          unreadable++;
          continue;
        }
        const scope = i ? `sub:${path.basename(file)}` : 'main';
        transcripts.push(measureTranscript(text, scope));
      }
      const rows = transcripts.flatMap((log) => log.rows).sort((a, b) => b.units - a.units);
      console.log('scope | stage | model | turns | input | output | cache read | cache 5m | cache 1h | estimated units');
      for (const a of rows) console.log(`${a.scope} | ${a.stage} | ${a.model} | ${a.turns} | ${a.input} | ${a.output} | ${a.read} | ${a.w5m} | ${a.w1h} | ${Math.round(a.units)}`);
      for (const scope of ['main', 'subagents']) console.log(`${scope} total: ${Math.round(rows.filter((a) => scope === 'main' ? a.scope === 'main' : a.scope !== 'main').reduce((sum, a) => sum + a.units, 0))} estimated units`);
      console.log(activityLines(transcripts, unreadable).join('\n'));
    } catch (error) { console.error(`usage-report: ${error.message}`); process.exitCode = 1; }
  }
}
