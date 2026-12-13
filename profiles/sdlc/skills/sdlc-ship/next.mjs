// Read-only consistency check. The main session verifies the user message and
// Git/GitHub evidence. Never execute commands or grant permission from this file.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fingerprint } from '../sdlc-preflight/facts.mjs';

export function nextAction(root, { scope, decision, observed = {} }) {
  const { files, issues } = scope;
  if (!scope.head || !scope.summary || !Array.isArray(files) || !files.length || !Array.isArray(issues)) {
    throw new Error('Expected starting head, summary, files and issues in scope');
  }
  const actions = ['commit', 'push', 'pr', ...issues.map((_, i) => `issue-${i + 1}`), 'comment'];
  const unresolved = actions.filter((key) => !['verified', 'missing'].includes(observed[key]));
  if (unresolved.length) return { inspect: unresolved };
  const pending = actions.filter((key) => observed[key] === 'missing');
  if (!pending.length) return { complete: true };

  // Keep the original action list stable as work completes. An action that
  // was already done at approval time cannot silently enter the approved set.
  const contents = fingerprint(root, files);
  const id = (keys) => createHash('sha256').update(JSON.stringify([scope, contents, keys])).digest('hex');
  if (decision?.source !== 'user' || !decision.reply || !Array.isArray(decision.actions)
    || decision.id !== id(decision.actions) || pending.some((key) => !decision.actions.includes(key))) {
    return { needsApproval: id(pending), actions: pending };
  }
  if (decision.answer !== 'approved') return { stopped: true };
  return { next: pending[0] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ticket = process.argv[2];
  if (!/^\d+$/.test(ticket)) throw new Error('Usage: node next.mjs <TICKET>');
  const record = fs.readFileSync(path.join('.sdlc', ticket, 'tmp', 'ship.json'), 'utf8');
  console.log(JSON.stringify(nextAction(process.cwd(), JSON.parse(record))));
}
