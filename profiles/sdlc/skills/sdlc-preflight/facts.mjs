#!/usr/bin/env node
// Installed by ai-bootstrap with the sdlc-preflight skill. Prints a short fact sheet for the verifier,
// so it judges the exceptions instead of collecting the facts by hand:
//
//   node <settings>/skills/sdlc-preflight/facts.mjs <TICKET> [--base <ref>]
//
// <settings> is `.claude` or `.github`. Run it anywhere inside the repository. The base defaults to
// origin/HEAD, then main. It reads .sdlc/<TICKET>/ and git, and changes nothing.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const RUN_KINDS = ['Red', 'Green', 'Subset', 'Lint'];
const MAX_ITEMS = 15;

// The text under a "## <title>" heading, up to the next heading of level 1 or 2.
export function section(text, title) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => new RegExp(`^##\\s+${title}\\b`, 'i').test(l));
  if (start < 0) return '';
  const end = lines.findIndex((l, i) => i > start && /^#{1,2}\s/.test(l));
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n');
}

export function frontmatterStatus(text) {
  return text.match(/^---\r?\n[\s\S]*?^status:\s*(\S+)/m)?.[1] ?? 'missing';
}

export function criteria(planText) {
  const items = section(planText, 'Acceptance criteria')
    .split('\n')
    .map((l) => l.match(/^\s*[-*]\s*\[([ xX])\]\s*(.*)$/))
    .filter(Boolean)
    .map(([, mark, text]) => ({ done: mark !== ' ', postDeploy: /\(post-deploy/i.test(text) }));
  const pre = items.filter((c) => !c.postDeploy);
  return { pre: pre.length, preDone: pre.filter((c) => c.done).length, post: items.length - pre.length };
}

export function normalizePath(p) {
  return p.trim().replace(/^`|`$/g, '').replace(/\\/g, '/').replace(/^\.\//, '');
}

// A line that says the check does not exist, such as `- Lint: none, no linter is configured`.
const NOT_RUN = /^[\s*`]*(none|n\/a|not (configured|applicable|run)|no (linter|lint|suite|tests?)\b|skipped)/i;

// Run lines look like `- Red: <command> - <outcome>`; the kind may be bold or in backticks.
export function testRuns(resultText) {
  const counts = Object.fromEntries(RUN_KINDS.map((k) => [k, 0]));
  for (const line of resultText.split('\n')) {
    const m = line.match(/^\s*[-*]\s*[*`]*(Red|Green|Subset|Lint)[*`]*\s*:(.*)$/i);
    if (m && !NOT_RUN.test(m[2])) counts[RUN_KINDS.find((k) => k.toLowerCase() === m[1].toLowerCase())]++;
  }
  return counts;
}

// The list under a "Rules applied" line: `- path/file: name; name` (or `none`), as `rules.mjs --names` prints it.
export function rulesApplied(resultText) {
  const records = new Map();
  let inList = false;
  for (const line of resultText.split('\n')) {
    if (/rules applied/i.test(line)) {
      inList = true;
      continue;
    }
    if (!inList || !line.trim()) continue;
    const item = line.match(/^\s*[-*]\s*(.+?):\s+(.*)$/);
    if (!item) {
      inList = false;
      continue;
    }
    const names = item[2].replace(/`/g, '').split(/[;,]/).map((n) => n.trim().toLowerCase()).filter((n) => n && !/^none( applied)?$/.test(n));
    records.set(normalizePath(item[1]), names);
  }
  return records;
}

// A path counts as mentioned only as a whole, so `a.py` does not match inside `data.py` or `a.pyi`.
export function mentions(text, file) {
  const escaped = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\w./-])${escaped}($|[^\\w/-]|\\.(?!\\w))`, 'm').test(text);
}

function git(root, args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

function resolveBase(root, requested) {
  const candidates = requested ? [requested] : [spawnSync('git', ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim(), 'main'];
  const base = candidates.find((ref) => ref && spawnSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd: root }).status === 0);
  if (!base) throw new Error(`base ${requested ?? 'origin/HEAD or main'} not found; pass --base <ref>`);
  return base;
}

function changedFiles(root, base) {
  const lists = [
    git(root, ['diff', '--name-only', `${base}...HEAD`]),
    git(root, ['diff', '--name-only', '--cached']),
    git(root, ['diff', '--name-only']),
    git(root, ['ls-files', '--others', '--exclude-standard']),
  ];
  return [...new Set(lists.flatMap((l) => l.split('\n').map((f) => f.trim()).filter(Boolean)))].sort();
}

// The rules module installed next to the rule index, or null when the repository has none.
export async function loadRulesModule(root) {
  const script = path.join(root, '.ai-bootstrap', 'rules.mjs');
  if (!fs.existsSync(script)) return null;
  const module = await import(pathToFileURL(script).href);
  return { ...module, rules: module.loadRules() };
}

function list(lines) {
  if (!lines.length) return ['- none'];
  return [...lines.slice(0, MAX_ITEMS), ...(lines.length > MAX_ITEMS ? [`- ... and ${lines.length - MAX_ITEMS} more`] : [])];
}

const sameNames = (a, b) => a.length === b.length && [...a].sort().every((n, i) => n === [...b].sort()[i]);

// The runs sdlc-implement/run.mjs recorded: { ts, task, kind, command, exit, last } per line.
export function ledgerPath(root, ticket) {
  return path.join(root, '.sdlc', ticket, 'ledger.jsonl');
}

export function readLedger(root, ticket) {
  const file = ledgerPath(root, ticket);
  if (!fs.existsSync(file)) return [];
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

// What a task's "Test runs" claim that the ledger does not back: a kind with no run.mjs run for the task,
// a Red that never failed, a Green that never passed.
export function runEvidence(task, ledger) {
  const mine = ledger.filter((e) => e.task === task.n);
  return RUN_KINDS.filter((kind) => task.runs[kind]).flatMap((kind) => {
    const runs = mine.filter((e) => e.kind === kind);
    if (!runs.length) return [`${kind} is recorded, but run.mjs has no ${kind} run for this task`];
    if (kind === 'Red' && runs.every((e) => e.exit === 0)) return ['Red is recorded, but every Red run through run.mjs passed'];
    if (kind === 'Green' && runs.every((e) => e.exit !== 0)) return ['Green is recorded, but every Green run through run.mjs failed'];
    return [];
  });
}

export function readTasks(root, ticket) {
  const taskDir = path.join(root, '.sdlc', ticket, 'tasks');
  return (fs.existsSync(taskDir) ? fs.readdirSync(taskDir) : [])
    .map((f) => f.match(/^task(\d+)\.md$/)?.[1])
    .filter(Boolean)
    .map(Number)
    .sort((a, b) => a - b)
    .map((n) => {
      const text = fs.readFileSync(path.join(taskDir, `task${n}.md`), 'utf8');
      const result = section(text, 'Result');
      return { n, text, result, status: frontmatterStatus(text), runs: testRuns(result), rules: rulesApplied(result) };
    });
}

// The facts as data; the SDLC hooks use it to judge a subagent's work. A rule-name gap has `task` null
// when no task records the file at all.
export async function collect(root, ticket, requestedBase) {
  const dir = path.join(root, '.sdlc', ticket);
  if (!fs.existsSync(dir)) throw new Error(`no ticket folder .sdlc/${ticket}/`);
  const read = (rel) => (fs.existsSync(path.join(dir, rel)) ? fs.readFileSync(path.join(dir, rel), 'utf8') : '');
  const plan = read('plan.md');
  const baseline = section(read('discovery/code.md'), 'Baseline state');
  const ledger = readLedger(root, ticket);
  const tasks = readTasks(root, ticket).map((t) => ({ ...t, evidence: runEvidence(t, ledger) }));

  const base = resolveBase(root, requestedBase);
  const changed = changedFiles(root, base);
  const preExisting = changed.filter((f) => mentions(baseline, f));
  const ticketFiles = changed.filter((f) => !preExisting.includes(f));
  const unmentioned = ticketFiles.filter((f) => !tasks.some((t) => mentions(t.text, f)));

  const rulesModule = await loadRulesModule(root);
  const matcher = rulesModule && ((file) => rulesModule.matchRules([path.join(root, file)], rulesModule.rules, root).map((r) => r.name));
  const gaps = matcher ? [] : null;
  if (matcher) {
    for (const file of ticketFiles.filter((f) => fs.existsSync(path.join(root, f)))) {
      const expected = matcher(file);
      const records = tasks.filter((t) => t.rules.has(file));
      if (!records.length) {
        if (expected.length) gaps.push({ task: null, file, expected, recorded: null });
        continue;
      }
      for (const t of records) {
        if (!sameNames(t.rules.get(file), expected)) gaps.push({ task: t.n, file, expected, recorded: t.rules.get(file) });
      }
    }
  }

  return {
    ticket,
    base,
    plan: { status: frontmatterStatus(plan), criteria: criteria(plan) },
    tasks,
    ledger: ledger.length,
    ticketFiles,
    preExisting,
    unmentioned,
    gaps,
    committed: git(root, ['diff', '--shortstat', `${base}...HEAD`]).trim() || 'no committed changes',
    uncommitted: git(root, ['diff', '--shortstat', 'HEAD']).trim(),
    untracked: git(root, ['ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean).length,
  };
}

export function gapLine(gap) {
  const show = (names) => names.join('; ') || 'none';
  return gap.task === null ? `- no task records \`${gap.file}\`: script ${show(gap.expected)}` : `- task ${gap.task} \`${gap.file}\`: script ${show(gap.expected)}; task ${show(gap.recorded)}`;
}

export function render(f) {
  const c = f.plan.criteria;
  return [
    `# Preflight facts: ticket ${f.ticket}, base ${f.base}`,
    `Plan: status ${f.plan.status}; pre-deploy criteria ${c.preDone} of ${c.pre} checked; post-deploy criteria ${c.post}`,
    `Diff ${f.base}...HEAD: ${f.committed}`,
    `Uncommitted: ${f.uncommitted || 'none'}; untracked files: ${f.untracked}`,
    `Changed files: ${f.ticketFiles.length} (plus ${f.preExisting.length} listed in "Baseline state", not checked)`,
    '',
    '## Tasks',
    ...list(
      f.tasks.map((t) => {
        const missing = RUN_KINDS.filter((k) => !t.runs[k]);
        const runs = RUN_KINDS.map((k) => `${k} ${t.runs[k]}`).join(', ');
        return `- task ${t.n}: status ${t.status}; runs ${runs}${missing.length ? ` (none: ${missing.join(', ')})` : ''}; rules recorded for ${t.rules.size} files`;
      }),
    ),
    '',
    `## Runs without ledger evidence (${f.ledger} runs in ledger.jsonl)`,
    ...list(f.tasks.flatMap((t) => t.evidence.map((e) => `- task ${t.n}: ${e}`))),
    '',
    '## Rule-name gaps',
    ...(f.gaps ? list(f.gaps.map(gapLine)) : ['- not checked: .ai-bootstrap/rules.mjs not found']),
    '',
    '## Changed files no task mentions',
    ...list(f.unmentioned.map((file) => `- \`${file}\``)),
  ].join('\n');
}

export async function facts(root, ticket, requestedBase) {
  return render(await collect(root, ticket, requestedBase));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const baseAt = args.indexOf('--base');
  const base = baseAt >= 0 ? args[baseAt + 1] : undefined;
  const ticket = args.filter((_, i) => baseAt < 0 || (i !== baseAt && i !== baseAt + 1))[0];
  if (!ticket || ticket.startsWith('-') || (baseAt >= 0 && !base)) {
    console.error('usage: node <settings>/skills/sdlc-preflight/facts.mjs <TICKET> [--base <ref>]');
    process.exitCode = 1;
  } else {
    try {
      const root = git(process.cwd(), ['rev-parse', '--show-toplevel']).trim();
      console.log(await facts(root, ticket, base));
    } catch (error) {
      console.error(`facts.mjs: ${error.message}`);
      process.exitCode = 1;
    }
  }
}
