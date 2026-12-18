#!/usr/bin/env node
// Stage 6 only. Run from the ticket checkout, once before dispatch and once after both workers stop.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { frontmatterStatus, hasTaskResult, ledgerPath, readLedger, readTasks, runEvidence } from '../sdlc-preflight/facts.mjs';

const TICKET_BRANCH = /^[^/]+\/(\d+)-/;
const WORKER_MARKER = 'tmp/parallel-worker.json';
const BATCH_FILE = 'tmp/parallel.json';
const WORKTREE_DIR = 'tmp/parallel';
const MAX_BUFFER = 64 * 1024 * 1024;

function git(cwd, args, { index, input } = {}) {
  const env = index ? { ...process.env, GIT_INDEX_FILE: index } : process.env;
  const result = spawnSync('git', args, { cwd, env, input, maxBuffer: MAX_BUFFER });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`git ${args[0]} failed in ${cwd}: ${result.stderr.toString().trim()}`);
  return result.stdout;
}

const ref = (root, ...args) => git(root, args).toString().trim();
const splitPaths = (output) => output.toString().split('\0').filter(Boolean);
const read = (file) => fs.readFileSync(file, 'utf8');
const readJson = (file) => fs.existsSync(file) ? JSON.parse(read(file)) : null;
const taskName = (n) => `tasks/task${n}.md`;
const workerDir = (dir, n) => path.join(dir, WORKTREE_DIR, `task${n}`);

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, content);
  fs.renameSync(temp, file);
}

function field(task, key) {
  const header = task.text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1];
  try {
    const value = JSON.parse(header?.match(new RegExp(`^${key}:[ \\t]*(.+)$`, 'm'))?.[1] ?? 'null');
    return Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function fileScope(task) {
  const files = field(task, 'parallel_paths');
  const valid = files?.length && files.every((file) => typeof file === 'string' && file.split('/').every((part) =>
    part && !['.', '..', '.git', '.sdlc'].includes(part.toLowerCase()) && !/[\\:*?"<>|\u0000-\u001f]/.test(part)));
  return valid ? files.map((file) => file.toLowerCase()) : null;
}

function overlaps(left, right) {
  return left.some((a) => right.some((b) => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)));
}

function selectPair(tasks) {
  if (tasks.some((task) => task.status === 'in-progress')) return [];
  const done = new Set(tasks.filter((task) => task.status === 'done').map((task) => task.n));
  const ready = tasks.filter((task) =>
    task.status === 'todo' && field(task, 'depends_on')?.every((dependency) => done.has(dependency)));
  const first = ready[0];
  const scope = first && fileScope(first);
  if (!scope) return [];
  const second = ready.slice(1).find((task) => {
    const other = fileScope(task);
    return other && !overlaps(scope, other);
  });
  return second ? [first.n, second.n] : [];
}

// An alternate index captures the actual files, including uncommitted prerequisites and new files.
// The checked-out branch and its real index are used only as read inputs.
function writeTree(root, dir, base, stage) {
  const temp = fs.mkdtempSync(path.join(dir, 'index-'));
  const index = path.join(temp, 'index');
  try {
    git(root, ['read-tree', base], { index });
    stage(index);
    return git(root, ['write-tree'], { index }).toString().trim();
  } finally {
    fs.rmSync(index, { force: true });
    fs.rmSync(`${index}.lock`, { force: true });
    fs.rmdirSync(temp);
  }
}

const snapshot = (root, dir) => writeTree(root, dir, 'HEAD', (index) => git(root, ['add', '-A'], { index }));
const diff = (root, from, to) => git(root, [
  'diff', '--binary', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-color', '--src-prefix=a/', '--dst-prefix=b/', from, to, '--',
]);
const changed = (root, from, to) => splitPaths(git(root, ['diff', '--name-only', '-z', '--no-renames', from, to, '--']));

function copy(source, destination) {
  if (!fs.existsSync(source)) return;
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.cpSync(source, destination, { recursive: true });
}

function prepareWorker(root, dir, ticket, batch, n) {
  const worker = workerDir(dir, n);
  const artifacts = path.join(worker, '.sdlc', ticket);
  const marker = path.join(artifacts, WORKER_MARKER);
  if (readJson(marker)?.task === n) return;
  const branch = `sdlc/${ticket}-parallel-task${n}`;
  if (!fs.existsSync(worker)) {
    fs.mkdirSync(path.dirname(worker), { recursive: true });
    git(root, ['worktree', 'add', '-b', branch, worker, batch.head]);
  }
  if (ref(worker, 'branch', '--show-current') !== branch || ref(worker, 'rev-parse', 'HEAD') !== batch.head) {
    throw new Error(`Task ${n} already has a different checkout at ${worker}`);
  }
  const tree = snapshot(worker, path.join(dir, 'tmp'));
  if (tree !== batch.baseline) {
    if (tree !== ref(root, 'rev-parse', `${batch.head}^{tree}`)) throw new Error(`Task ${n} worktree has unexpected changes: ${worker}`);
    const patch = diff(root, batch.head, batch.baseline);
    if (patch.length) git(worker, ['apply', '--whitespace=nowarn', '-'], { input: patch });
  }
  for (const file of ['plan.md', 'discovery', 'tasks', 'verification']) {
    copy(path.join(dir, file), path.join(artifacts, file));
  }
  for (const file of ['.agents/skills', '.claude/skills', '.github/skills', '.ai-bootstrap/rules.mjs', '.ai-bootstrap/rules.json']) {
    copy(path.join(root, file), path.join(worker, file));
  }
  if (snapshot(worker, path.join(dir, 'tmp')) !== batch.baseline) throw new Error(`Task ${n} checkout does not match the parallel baseline`);
  const task = path.join(artifacts, taskName(n));
  write(task, read(task).replace(/^status:[ \t]*todo\b/m, 'status: in-progress'));
  write(marker, JSON.stringify({ task: n }));
}

function prepare(root, dir, ticket, tasks, batch, batchPath) {
  if (batch?.integrated && batch.tasks.some((n) => tasks.find((task) => task.n === n)?.status !== 'done')) {
    return { mode: 'integrated', tasks: batch.tasks };
  }
  if (!batch || batch.integrated) {
    const pair = selectPair(tasks);
    if (!pair.length) return { mode: 'serial' };
    git(root, ['check-ignore', '-q', '--', `.sdlc/${ticket}/tmp/check`]);
    fs.mkdirSync(path.join(dir, 'tmp'), { recursive: true });
    batch = { tasks: pair, head: ref(root, 'rev-parse', 'HEAD'), baseline: snapshot(root, path.join(dir, 'tmp')) };
    write(batchPath, JSON.stringify(batch));
  }
  if (ref(root, 'rev-parse', 'HEAD') !== batch.head) throw new Error('The ticket branch moved after parallel preparation');
  for (const n of batch.tasks) prepareWorker(root, dir, ticket, batch, n);
  return { mode: 'parallel', tasks: batch.tasks.map((n) => ({ task: n, cwd: workerDir(dir, n), artifact: `.sdlc/${ticket}/${taskName(n)}` })) };
}

// Take the two sections written by the implementer and preserve the canonical task definition and status.
function taskSections(text) {
  return text.split(/(^##[ \t]+(?:Result|Side findings)[ \t]*\r?\n[\s\S]*?)(?=^#{1,2}[ \t]|(?![\s\S]))/gim);
}

function workerResult(root, dir, ticket, batch, task) {
  const worker = workerDir(dir, task.n);
  const marker = path.join(worker, '.sdlc', ticket, WORKER_MARKER);
  if (readJson(marker)?.task !== task.n || ref(worker, 'rev-parse', 'HEAD') !== batch.head) {
    throw new Error(`Task ${task.n} is missing its prepared parallel checkout`);
  }
  const tree = snapshot(worker, path.join(dir, 'tmp'));
  const files = changed(root, batch.baseline, tree);
  const scope = fileScope(task);
  const extra = files.filter((file) => !scope?.includes(file.toLowerCase()));
  if (extra.length) throw new Error(`Task ${task.n} changed paths outside its parallel scope: ${extra.join(', ')}`);
  const result = readTasks(worker, ticket).find((item) => item.n === task.n);
  const entries = readLedger(worker, ticket);
  const problems = result ? runEvidence(result, entries) : [];
  if (!result || !hasTaskResult(result.result) || !Object.values(result.runs).some(Boolean)
      || !entries.length || entries.some((entry) => entry.task !== task.n) || problems.length) {
    throw new Error(`Task ${task.n} needs a complete Result and task-specific test evidence${problems.length ? `: ${problems.join('; ')}` : ''}`);
  }
  if (!result.changed || files.some((file) => !result.changed.includes(file)) || result.changed.some((file) => !files.includes(file))) {
    throw new Error(`Task ${task.n} must record its actual changed files in Result: ${files.join(', ') || 'none'}`);
  }
  const original = taskSections(task.text);
  const updated = taskSections(result.text);
  if (original.length !== 5 || updated.length !== 5 || original.some((part, i) => i % 2 === 0 && part !== updated[i])) {
    throw new Error(`Task ${task.n} changed its task definition or is missing Result or Side findings`);
  }
  return {
    patch: diff(root, batch.baseline, tree),
    taskText: original.map((part, i) => i % 2 ? updated[i] : part).join(''),
    entries,
    files,
  };
}

function integrate(root, dir, ticket, tasks, batch, batchPath) {
  if (!batch) throw new Error('No parallel batch has been prepared');
  if (batch.integrated) return { mode: 'integrated', tasks: batch.tasks };
  if (ref(root, 'rev-parse', 'HEAD') !== batch.head) throw new Error('The ticket branch moved after parallel preparation');
  const pair = batch.tasks.map((n) => tasks.find((task) => task.n === n && task.status === 'in-progress'));
  if (pair.some((task) => !task)) throw new Error('Both canonical tasks must be in progress before integration');
  const results = pair.map((task) => workerResult(root, dir, ticket, batch, task));
  if (overlaps(results[0].files.map((file) => file.toLowerCase()), results[1].files.map((file) => file.toLowerCase()))) {
    throw new Error('Parallel workers changed overlapping paths');
  }
  const patch = Buffer.concat(results.map((result) => result.patch));
  const scratch = path.join(dir, 'tmp');
  const expected = writeTree(root, scratch, batch.baseline, (index) => {
    if (patch.length) git(root, ['apply', '--cached', '--whitespace=nowarn', '-'], { index, input: patch });
  });
  const current = snapshot(root, scratch);
  if (batch.expected && batch.expected !== expected) throw new Error('Worker changes differ from the pending integration');
  if (current !== batch.baseline && (!batch.expected || current !== expected)) {
    throw new Error('The ticket checkout changed during parallel work; both worktrees have been kept');
  }
  batch.expected = expected;
  write(batchPath, JSON.stringify(batch));
  if (current !== expected) git(root, ['apply', '--whitespace=nowarn', '-'], { input: patch });
  if (snapshot(root, scratch) !== expected) throw new Error('The integrated files differ from the expected tree');
  const ledger = ledgerPath(root, ticket);
  const previous = fs.existsSync(ledger) ? read(ledger) : '';
  const seen = new Set(previous.split(/\r?\n/));
  const imports = results.flatMap((result) => result.entries).sort((a, b) => a.ts.localeCompare(b.ts));
  const lines = [...new Set(imports.map((entry) => JSON.stringify(entry)))].filter((line) => !seen.has(line));
  if (lines.length) {
    const separator = previous && !previous.endsWith('\n') ? '\n' : '';
    write(ledger, `${previous}${separator}${lines.join('\n')}\n`);
  }
  for (const [i, result] of results.entries()) write(path.join(dir, taskName(pair[i].n)), result.taskText);
  batch.integrated = true;
  write(batchPath, JSON.stringify(batch));
  return { mode: 'integrated', tasks: batch.tasks };
}

function main(action) {
  if (!['prepare', 'integrate'].includes(action)) throw new Error('usage: node <settings>/skills/sdlc-implement/parallel.mjs <prepare|integrate>');
  const root = ref(process.cwd(), 'rev-parse', '--show-toplevel');
  const ticket = ref(root, 'branch', '--show-current').match(TICKET_BRANCH)?.[1];
  if (!ticket) throw new Error('Run from the ticket branch');
  const dir = path.join(root, '.sdlc', ticket);
  if (readJson(path.join(dir, WORKER_MARKER))) throw new Error('Run from the canonical ticket checkout');
  const plan = path.join(dir, 'plan.md');
  if (!fs.existsSync(plan) || frontmatterStatus(read(plan)) !== 'approved') throw new Error('Parallel implementation requires an approved plan');
  const tasks = readTasks(root, ticket);
  const batchPath = path.join(dir, BATCH_FILE);
  const batch = readJson(batchPath);
  return (action === 'prepare' ? prepare : integrate)(root, dir, ticket, tasks, batch, batchPath);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(JSON.stringify(main(process.argv[2])));
  } catch (error) {
    console.error(`parallel.mjs: ${error.message}`);
    process.exitCode = 1;
  }
}
