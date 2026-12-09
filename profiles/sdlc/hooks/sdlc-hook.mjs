#!/usr/bin/env node
// Installed by ai-bootstrap with the sdlc profile. Claude Code hooks that enforce the deterministic rules
// of the SDLC pipeline, so the agents do not have to check them by hand:
//
//   node .ai-bootstrap/hooks/sdlc-hook.mjs <event>    (reads the hook JSON from stdin)
//
// PreToolUse guards the tool calls (lib/guards.mjs); SubagentStart and SubagentStop give the verifier and the
// reviewer their facts and send a subagent back while its artifact is incomplete (lib/subagents.mjs).
//
// Without a .sdlc/ folder the hook does nothing. SDLC_HOOKS=off in the environment turns it off.
// A failing hook never blocks the tool call: it reports on stderr and exits 0.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preToolUse } from './lib/guards.mjs';
import { subagentStart, subagentStop } from './lib/subagents.mjs';
import { context } from './lib/ticket.mjs';

const HANDLERS = { PreToolUse: preToolUse, SubagentStart: subagentStart, SubagentStop: subagentStop };

// The hook output for one event, or null when there is nothing to say.
export async function run(event, input, env = process.env) {
  if (env.SDLC_HOOKS === 'off') return null;
  const handler = HANDLERS[event];
  if (!handler) return null;
  const ctx = context(input, env);
  if (!ctx.root) return null;
  const found = await handler(input, ctx);
  if (event === 'SubagentStart') return found ? { hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: found } } : null;
  if (event === 'SubagentStop') return found ? { decision: 'block', reason: found } : null;
  if (event === 'PreToolUse') {
    const decision = found.some((f) => f.decision === 'deny') ? 'deny' : found.length ? 'ask' : null;
    if (!decision) return null;
    const reasons = [...new Set(found.filter((f) => f.decision === decision).map((f) => f.reason))];
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decision, permissionDecisionReason: reasons.join('\n') } };
  }
  return null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8'));
    const output = await run(process.argv[2] ?? input.hook_event_name, input);
    if (output) process.stdout.write(JSON.stringify(output));
  } catch (error) {
    console.error(`ai-bootstrap sdlc hook: ${error.message}`);
  }
}
