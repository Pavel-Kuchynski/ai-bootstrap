#!/usr/bin/env node
// Installed by ai-bootstrap with the sdlc profile. Claude Code hooks that enforce the deterministic rules
// of the SDLC pipeline, so the agents do not have to check them by hand:
//
//   node .ai-bootstrap/hooks/sdlc-hook.mjs <event>    (reads the hook JSON from stdin)
//
// PreToolUse guards the tool calls (lib/guards.mjs); SubagentStart and SubagentStop give the verifier and the
// reviewer their facts and send a subagent back while its artifact is incomplete (lib/subagents.mjs);
// SessionStart and UserPromptSubmit give the orchestrator the environment and the ticket status (lib/session.mjs).
//
// Without a .sdlc/ folder the hook does nothing. SDLC_HOOKS=off in the environment turns it off;
// SDLC_HOOKS_SKIP=<check>[,<check>] turns off single checks (the names are in the log and in a denial:
// `side-findings`, `verifier-launch`, `sdlc-implementer-stop`, ...).
// A failing hook never blocks the tool call: it reports on stderr and exits 0.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preToolUse } from './lib/guards.mjs';
import { detail, writeLog } from './lib/log.mjs';
import { sessionStart, userPromptSubmit } from './lib/session.mjs';
import { subagentStart, subagentStop } from './lib/subagents.mjs';
import { context, findRoot } from './lib/ticket.mjs';

const HANDLERS = { PreToolUse: preToolUse, SubagentStart: subagentStart, SubagentStop: subagentStop, SessionStart: sessionStart, UserPromptSubmit: userPromptSubmit };
// The check name in the log for events whose handler returns plain text.
const TEXT_CHECKS = { SessionStart: () => 'session-env', UserPromptSubmit: () => 'status-line', SubagentStart: (type) => `${type}-context`, SubagentStop: (type) => `${type}-stop` };

// The hook output for one event, or null when there is nothing to say.
export async function run(event, input, env = process.env) {
  if (env.SDLC_HOOKS === 'off') return null;
  const handler = HANDLERS[event];
  if (!handler) return null;
  const started = Date.now();
  const ctx = context(input, env);
  // A session can start on a ticket branch before .sdlc/ exists (stage 1); everything else needs it.
  if (!ctx.root && event !== 'SessionStart') return null;
  const skip = new Set(String(env.SDLC_HOOKS_SKIP ?? '').split(',').map((s) => s.trim()).filter(Boolean));
  let found = await handler(input, ctx, env);
  if (skip.size && Array.isArray(found)) found = found.filter((f) => !skip.has(f.check));
  else if (skip.size && typeof found === 'string' && skip.has(TEXT_CHECKS[event](input.agent_type))) found = null;
  const { output, results } = respond(event, found, input);
  const ticket = ctx.root ? ctx.ticket : null;
  writeLog(ctx.root, { hook: 'sdlc', event, tool: input.tool_name ?? null, agent: input.agent_type ?? null, ticket, ms: Date.now() - started, results }, env);
  return output;
}

// The hook output and what the log records about it: { check, decision, detail } per result.
function respond(event, found, input) {
  if (event !== 'PreToolUse') {
    if (!found) return { output: null, results: [] };
    const check = TEXT_CHECKS[event](input.agent_type);
    // The log keeps every problem of a block, not only the first: the message itself reaches only the subagent.
    if (event === 'SubagentStop') return { output: { decision: 'block', reason: found }, results: [{ check, decision: 'block', detail: detail(found.split('\n').slice(1, -1).map((l) => l.replace(/^- /, '')).join(' | ') || found, 600) }] };
    return { output: { hookSpecificOutput: { hookEventName: event, additionalContext: found } }, results: [{ check, decision: 'context', size: found.length }] };
  }
  const results = found.map((f) => ({ check: f.check, decision: f.decision, detail: detail(f.reason) }));
  const decision = found.some((f) => f.decision === 'deny') ? 'deny' : found.some((f) => f.decision === 'ask') ? 'ask' : null;
  const reasons = (kind) => [...new Set(found.filter((f) => f.decision === kind).map((f) => f.reason))].join('\n');
  if (decision) return { output: { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decision, permissionDecisionReason: reasons(decision) } }, results };
  return { output: found.length ? { hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: reasons('note') } } : null, results };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let input = {};
  try {
    input = JSON.parse(fs.readFileSync(0, 'utf8'));
    const output = await run(process.argv[2] ?? input.hook_event_name, input);
    if (output) process.stdout.write(JSON.stringify(output));
  } catch (error) {
    console.error(`ai-bootstrap sdlc hook: ${error.message}`);
    const root = findRoot(process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd());
    writeLog(root, { hook: 'sdlc', event: process.argv[2] ?? input.hook_event_name ?? null, tool: input.tool_name ?? null, agent: input.agent_type ?? null, error: error.message });
  }
}
