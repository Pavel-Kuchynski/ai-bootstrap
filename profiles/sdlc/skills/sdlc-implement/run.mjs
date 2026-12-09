#!/usr/bin/env node
// Installed by ai-bootstrap with the sdlc-implement skill. Runs a test or lint command for a task and
// records the run in .sdlc/<TICKET>/ledger.jsonl, so the "Test runs" a task reports can be checked
// against runs that really happened:
//
//   node <settings>/skills/sdlc-implement/run.mjs <Red|Green|Subset|Lint> [--task <N>] -- <command...>
//
// <settings> is `.claude` or `.github`. The ticket comes from the branch name (<type>/<TICKET>-<slug>),
// the task from --task or the task with `status: in-progress`. The command's output is passed through
// and its exit code is returned. Give a compound command as one quoted argument. The command runs in
// $SHELL (Git Bash on Windows), or in the system shell when SHELL is not set.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RUN_KINDS as KINDS, ledgerPath, readTasks } from '../sdlc-preflight/facts.mjs';

const MAX_LINE = 200;

export function parseArgs(argv) {
  const sep = argv.indexOf('--');
  const head = sep < 0 ? argv : argv.slice(0, sep);
  const command = sep < 0 ? [] : argv.slice(sep + 1);
  const kind = KINDS.find((k) => k.toLowerCase() === String(head[0] ?? '').toLowerCase());
  const taskAt = head.indexOf('--task');
  const task = taskAt >= 0 ? Number(head[taskAt + 1]) : null;
  if (!kind || !command.length || (taskAt >= 0 && !Number.isInteger(task))) return null;
  return { kind, task, command };
}

// One argument is a command line as typed; several are quoted for the shell where needed.
export function commandLine(command) {
  if (command.length === 1) return command[0];
  return command.map((a) => (/^[\w./:=@%+,-]+$/.test(a) ? a : `"${a.replace(/(["\\$`])/g, '\\$1')}"`)).join(' ');
}

export function lastLine(text) {
  const line = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).at(-1) ?? '';
  return line.length > MAX_LINE ? `${line.slice(0, MAX_LINE - 3)}...` : line;
}

function git(args) {
  const result = spawnSync('git', args, { encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : '';
}

function main(argv) {
  const args = parseArgs(argv);
  if (!args) {
    console.error('usage: node <settings>/skills/sdlc-implement/run.mjs <Red|Green|Subset|Lint> [--task <N>] -- <command...>');
    return 2;
  }
  const line = commandLine(args.command);
  // The agent types the command for its own shell: Git Bash on Windows sets SHELL, while Node's own
  // `shell: true` would use cmd.exe there.
  const shell = process.env.SHELL && fs.existsSync(process.env.SHELL) ? process.env.SHELL : null;
  const options = { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 };
  const child = shell ? spawnSync(shell, ['-c', line], options) : spawnSync(line, { ...options, shell: true });
  if (child.stdout) process.stdout.write(child.stdout);
  if (child.stderr) process.stderr.write(child.stderr);
  const exit = child.status ?? 1;
  const last = lastLine(`${child.stdout ?? ''}\n${child.stderr ?? ''}`) || (child.error ? child.error.message : '');

  const root = git(['rev-parse', '--show-toplevel']);
  const ticket = git(['branch', '--show-current']).match(/^[^/]+\/(\d+)-/)?.[1];
  if (!root || !ticket || !fs.existsSync(path.join(root, '.sdlc', ticket))) {
    console.error(`run.mjs: not recorded: no ticket branch with a .sdlc/<TICKET>/ folder (exit ${exit})`);
    return exit;
  }
  const task = args.task ?? readTasks(root, ticket).find((t) => t.status === 'in-progress')?.n ?? null;
  fs.appendFileSync(ledgerPath(root, ticket), `${JSON.stringify({ ts: new Date().toISOString(), task, kind: args.kind, command: line, exit, last })}\n`);
  console.error(`\nrun.mjs: recorded ${args.kind} for ${task ? `task ${task}` : 'no task (none in progress; pass --task)'}, exit ${exit}. For "Test runs":`);
  console.error(`- ${args.kind}: \`${line}\` - exit ${exit}: ${last}`);
  return exit;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
