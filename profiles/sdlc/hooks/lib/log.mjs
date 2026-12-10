// The hook log: one JSON line per hook call in .sdlc/hook-log.jsonl, written only when SDLC_HOOKS_LOG is
// set (1, true, on). It shows which checks fire, which misfire and what the hooks cost. rules.mjs writes
// the same format. A failure to log never affects the hook.
import fs from 'node:fs';
import path from 'node:path';

const MAX_DETAIL = 300;

export function logEnabled(env = process.env) {
  return /^(1|true|on|yes)$/i.test(String(env.SDLC_HOOKS_LOG ?? ''));
}

export function logPath(root) {
  return path.join(root, '.sdlc', 'hook-log.jsonl');
}

// The first line of a hook message, without the "SDLC hook: " prefix, short enough to scan.
export function detail(text, max = MAX_DETAIL) {
  const line = String(text ?? '').replace(/^SDLC hook: /, '').split('\n')[0];
  return line.length > max ? `${line.slice(0, max - 3)}...` : line;
}

export function writeLog(root, entry, env = process.env) {
  if (!logEnabled(env) || !root || !fs.existsSync(path.join(root, '.sdlc'))) return;
  try {
    fs.appendFileSync(logPath(root), `${JSON.stringify({ ts: new Date().toISOString(), ...entry })}\n`);
  } catch {}
}
