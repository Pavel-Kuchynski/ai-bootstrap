#!/usr/bin/env node
// Installed by ai-bootstrap with the sdlc profile. Summarises the hook log that the SDLC hooks and the rules
// hook write to .sdlc/hook-log.jsonl when SDLC_HOOKS_LOG is set:
//
//   node .ai-bootstrap/hooks/log-summary.mjs [--ticket <N>] [--since <ISO date>] [--last <N>] [<log file>]
//
// It prints how often each hook ran and how long it took, how often each check denied, asked, blocked or
// added context, per agent, the errors, and the latest decisions with their messages. It changes nothing.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function readLog(file) {
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
}

const percentile = (values, p) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};

function table(rows, header) {
  if (!rows.length) return ['- none'];
  const all = [header, ...rows].map((r) => r.map(String));
  const widths = header.map((_, i) => Math.max(...all.map((r) => r[i].length)));
  const line = (r) => r.map((c, i) => c.padEnd(widths[i])).join('  ').trimEnd();
  return [line(all[0]), widths.map((w) => '-'.repeat(w)).join('  '), ...all.slice(1).map(line)];
}

export function summarise(entries, { last = 15 } = {}) {
  const calls = entries.filter((e) => !e.error);
  const lines = [];
  const first = entries[0]?.ts;
  const end = entries.at(-1)?.ts;
  lines.push(`# Hook log: ${entries.length} entries${first ? `, ${first} to ${end}` : ''}`);
  const tickets = [...new Set(entries.map((e) => e.ticket).filter(Boolean))];
  if (tickets.length) lines.push(`Tickets: ${tickets.join(', ')}`);

  lines.push('', '## Hook calls');
  const byHook = new Map();
  for (const e of calls) {
    const key = `${e.hook} ${e.event}${e.tool ? ` ${e.tool}` : ''}`;
    byHook.set(key, [...(byHook.get(key) ?? []), e.ms ?? 0]);
  }
  lines.push(...table([...byHook].sort((a, b) => b[1].length - a[1].length).map(([k, ms]) => [k, ms.length, Math.round(ms.reduce((a, b) => a + b, 0) / ms.length), percentile(ms, 95)]), ['hook event tool', 'calls', 'avg ms', 'p95 ms']));

  lines.push('', '## Decisions per check');
  const byCheck = new Map();
  for (const e of calls) {
    for (const r of e.results ?? []) {
      const key = `${r.check}\t${r.decision}`;
      const row = byCheck.get(key) ?? { check: r.check, decision: r.decision, count: 0, agents: new Map() };
      row.count++;
      const agent = e.agent ?? 'main';
      row.agents.set(agent, (row.agents.get(agent) ?? 0) + 1);
      byCheck.set(key, row);
    }
  }
  lines.push(
    ...table(
      [...byCheck.values()].sort((a, b) => b.count - a.count).map((r) => [r.check, r.decision, r.count, [...r.agents].map(([a, n]) => `${a} ${n}`).join(', ')]),
      ['check', 'decision', 'count', 'agents'],
    ),
  );

  // A blocked stop may be retried; each usage value is cumulative for that agent.
  const latestUsage = new Map();
  for (const e of calls) if (e.usage && e.agent_id) latestUsage.set(e.agent_id, e);
  if (latestUsage.size) {
    lines.push('', '## Subagent usage (latest cumulative snapshot per agent; estimated units)');
    lines.push(...table([...latestUsage.values()].map((e) => [e.agent ?? 'unknown', e.agent_id, e.usage.turns, e.usage.input, e.usage.output, e.usage.read, Math.round(e.usage.units)]), ['agent', 'id', 'turns', 'input', 'output', 'cache read', 'units']));
  }

  const errors = entries.filter((e) => e.error);
  lines.push('', `## Errors (${errors.length})`);
  lines.push(...(errors.length ? errors.slice(-5).map((e) => `- ${e.ts} ${e.hook} ${e.event ?? ''} ${e.tool ?? ''}: ${e.error}`) : ['- none']));

  const decisions = calls.flatMap((e) => (e.results ?? []).filter((r) => ['deny', 'ask', 'block'].includes(r.decision)).map((r) => ({ e, r })));
  lines.push('', `## Latest denials, prompts and blocks (${Math.min(last, decisions.length)} of ${decisions.length})`);
  lines.push(...(decisions.length ? decisions.slice(-last).map(({ e, r }) => `- ${e.ts} ${r.decision} ${r.check} (${e.agent ?? 'main'}${e.tool ? `, ${e.tool}` : ''}): ${r.detail ?? ''}`) : ['- none']));
  return lines.join('\n');
}

export function filter(entries, { ticket, since } = {}) {
  return entries.filter((e) => (!ticket || e.ticket === ticket || (e.hook === 'rules' && !e.ticket)) && (!since || e.ts >= since));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const positional = args.filter((a, i) => !a.startsWith('--') && !['--ticket', '--since', '--last'].includes(args[i - 1]));
  const root = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).stdout?.trim() || process.cwd();
  const file = positional[0] ?? path.join(root, '.sdlc', 'hook-log.jsonl');
  if (!fs.existsSync(file)) {
    console.error(`log-summary: ${file} not found. Turn the log on with SDLC_HOOKS_LOG=1 (see the README, "Running the SDLC with the hook log").`);
    process.exitCode = 1;
  } else {
    const entries = filter(readLog(file), { ticket: option('--ticket'), since: option('--since') });
    console.log(summarise(entries, { last: Number(option('--last') ?? 15) }));
  }
}
