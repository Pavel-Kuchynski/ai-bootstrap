#!/usr/bin/env node
// Installed by ai-bootstrap with the sdlc-implement skill. Runs a test or lint command for a task and
// records the run in .sdlc/<TICKET>/ledger.jsonl, so the "Test runs" a task reports can be checked
// against runs that really happened:
//
//   node <settings>/skills/sdlc-implement/run.mjs <Red|Green|Subset|Lint> [--task <N> | --global] [--suite <name>] [--reproduction <reason>] -- <command...>
//
// <settings> is `.agents`, `.claude` or `.github`. The ticket comes from the branch name (<type>/<TICKET>-<slug>),
// the task from --task or the task with `status: in-progress`. --suite names a suite of the "Test suites"
// map in discovery/code.md: the run is recorded with the name and with a fingerprint of the files the suite
// covers, so the hooks can tell which suites ran and whether their content changed since. The command's
// output is passed through and its exit code is returned. Give a compound command as one quoted argument.
// The command runs in $SHELL (Git Bash on Windows), or in the system shell when SHELL is not set.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RUN_KINDS as KINDS, TEST_RUNS_HEADING, changedFiles, ledgerPath, readTasks, resolveBase, suiteFingerprint, suitesMap } from '../sdlc-preflight/facts.mjs';

const MAX_LINE = 200;

export function parseArgs(argv) {
  const sep = argv.indexOf('--');
  const head = sep < 0 ? argv : argv.slice(0, sep);
  const command = sep < 0 ? [] : argv.slice(sep + 1);
  const kind = KINDS.find((k) => k.toLowerCase() === String(head[0] ?? '').toLowerCase());
  const taskAt = head.indexOf('--task');
  const task = taskAt >= 0 ? Number(head[taskAt + 1]) : null;
  const suiteAt = head.indexOf('--suite');
  const suite = suiteAt >= 0 ? String(head[suiteAt + 1] ?? '').toLowerCase() : null;
  if (!kind || !command.length || (taskAt >= 0 && (!Number.isSafeInteger(task) || task < 1)) || (suiteAt >= 0 && !/^[\w][\w.-]*$/.test(suite))) return null;
  const global = head.includes('--global');
  const at = head.indexOf('--reproduction');
  const reproduction = at >= 0 ? head[at + 1]?.trim() : null;
  if (at >= 0 && (!reproduction || kind !== 'Red')) return null;
  if (global && (task || suite || reproduction)) return null;
  if (head.length !== 1 + (task ? 2 : 0) + (suite ? 2 : 0) + (reproduction ? 2 : 0) + Number(global)) return null;
  return { kind, task, suite, command, ...(global && { global }), ...(reproduction && { reproduction }) };
}

// The suite name and the fingerprint of its files for the ledger line, with a warning for a name the map lacks.
function suiteRecord(root, ticket, suite) {
  if (!suite) return {};
  try {
    const codeFile = path.join(root, '.sdlc', ticket, 'discovery', 'code.md');
    const map = suitesMap(fs.existsSync(codeFile) ? fs.readFileSync(codeFile, 'utf8') : '');
    if (!map.suites.some((s) => s.name === suite)) {
      console.error(`run.mjs: suite "${suite}" is not in the "Test suites" map of discovery/code.md (${map.suites.map((s) => s.name).join(', ') || 'no suites'}); recorded without a fingerprint`);
      return { suite };
    }
    return { suite, fp: suiteFingerprint(root, map, suite, changedFiles(root, resolveBase(root))) };
  } catch (error) {
    console.error(`run.mjs: no fingerprint for suite "${suite}": ${error.message}`);
    return { suite };
  }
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

// Record only in an existing task's Result section; preserve its other sections and line endings.
export function recordTaskRun(root, ticket, task, line) {
  if (!Number.isInteger(task) || task < 1) return false;
  const file = path.join(root, '.sdlc', ticket, 'tasks', `task${task}.md`);
  if (!fs.existsSync(file)) return false;
  const text = fs.readFileSync(file, 'utf8');
  const result = /^##\s+Result[^\r\n]*(?:\r?\n|$)/im.exec(text);
  if (!result) return false;
  const start = result.index + result[0].length;
  const next = /^##\s+/m.exec(text.slice(start));
  const end = next ? start + next.index : text.length;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  let body = text.slice(start, end);
  const heading = TEST_RUNS_HEADING.exec(body);
  if (heading) {
    const after = heading.index + heading[0].length;
    body = body.slice(0, after) + eol + line + body.slice(after);
  } else {
    body = body.replace(/\s*$/, '') + eol + eol + 'Test runs:' + eol + line + eol + eol;
  }
  fs.writeFileSync(file, text.slice(0, start) + body + text.slice(end));
  return true;
}

function main(argv) {
  const args = parseArgs(argv);
  if (!args) {
    console.error('usage: node <settings>/skills/sdlc-implement/run.mjs <Red|Green|Subset|Lint> [--task <N> | --global] [--suite <name>] [--reproduction <reason>] -- <command...>');
    return 2;
  }
  const line = commandLine(args.command);
  const root = git(['rev-parse', '--show-toplevel']);
  const ticket = git(['branch', '--show-current']).match(/^[^/]+\/(\d+)-/)?.[1];
  const hasTicket = root && ticket && fs.existsSync(path.join(root, '.sdlc', ticket));
  const tasks = hasTicket ? readTasks(root, ticket) : [];
  const active = tasks.filter((task) => task.status === 'in-progress');
  const marker = hasTicket && path.join(root, '.sdlc', ticket, 'tmp', 'parallel-worker.json');
  if (marker && fs.existsSync(marker)) {
    const { task } = JSON.parse(fs.readFileSync(marker, 'utf8'));
    if (args.task !== task) {
      console.error(`run.mjs: this parallel worktree requires --task ${task}`);
      return 2;
    }
  }
  if (!args.global && args.task === null && active.length > 1) {
    console.error('run.mjs: more than one task is in progress; pass --task <N>');
    return 2;
  }
  const task = args.task ?? active[0]?.n;
  if (hasTicket && !args.global && !active.some((t) => t.n === task)) {
    console.error('run.mjs: expected an in-progress task; pass --task <N> or --global for an unrecorded check');
    return 2;
  }
  const suite = hasTicket ? suiteRecord(root, ticket, args.suite) : {};
  // The agent types the command for its own shell: Git Bash on Windows sets SHELL, while Node's own
  // `shell: true` would use cmd.exe there.
  const shell = process.env.SHELL && fs.existsSync(process.env.SHELL) ? process.env.SHELL : null;
  const options = { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 };
  const child = shell ? spawnSync(shell, ['-c', line], options) : spawnSync(line, { ...options, shell: true });
  if (child.stdout) process.stdout.write(child.stdout);
  if (child.stderr) process.stderr.write(child.stderr);
  const exit = child.status ?? 1;
  const last = lastLine(`${child.stdout ?? ''}\n${child.stderr ?? ''}`) || (child.error ? child.error.message : '');

  if (args.global) {
    console.error('run.mjs: global check, not recorded as task evidence');
    return exit;
  }
  if (!hasTicket) {
    console.error(`run.mjs: not recorded: no ticket branch with a .sdlc/<TICKET>/ folder (exit ${exit})`);
    return exit;
  }
  const unstable = suite.fp && suite.fp !== suiteRecord(root, ticket, args.suite).fp;
  if (unstable) console.error('run.mjs: covered files changed during this run; rerun on stable content');
  const setupError = args.kind === 'Red' && (child.error || child.signal ||
    /^(?:E\s+)?(?:ModuleNotFoundError:|ImportError while importing test module)|\berrors? during collection\b/im.test(child.stdout + '\n' + child.stderr));
  const entry = { ts: new Date().toISOString(), task, kind: args.kind, ...suite, command: line, exit, last };
  if (unstable) entry.unstable = true;
  if (setupError) entry.setupError = true;
  if (args.reproduction) entry.reproduction = args.reproduction;
  fs.appendFileSync(ledgerPath(root, ticket), `${JSON.stringify(entry)}\n`);
  const note = args.reproduction ? ' (late reproduction)' : setupError ? ' (setup error)' : '';
  const runLine = `- ${args.kind}${args.suite ? ` (${args.suite})` : ''}: \`${line}\` - exit ${exit}: ${last}${note}${unstable ? ' (covered files changed during run)' : ''}`;
  let recorded = false;
  try { recorded = recordTaskRun(root, ticket, task, runLine); } catch (error) { console.error(`run.mjs: task update failed: ${error.message}`); }
  console.error(`\nrun.mjs: recorded ${args.kind} for task ${task}, exit ${exit}. For "Test runs":`);
  console.error(runLine);
  if (!recorded) console.error('run.mjs: could not update task Result; copy the line above into its Test runs.');
  return unstable && exit === 0 ? 1 : exit;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
