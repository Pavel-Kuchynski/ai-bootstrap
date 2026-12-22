#!/usr/bin/env node
// Installed by ai-bootstrap with the sdlc-preflight skill. Prints a short fact sheet for the verifier,
// so it judges the exceptions instead of collecting the facts by hand:
//
//   node <settings>/skills/sdlc-preflight/facts.mjs <TICKET> [--base <ref>]
//
// <settings> is `.agents`, `.claude` or `.github`. Run it anywhere inside the repository. The base defaults to
// origin/HEAD, then main. It reads .sdlc/<TICKET>/ and git, and changes nothing.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const RUN_KINDS = ['Red', 'Green', 'Subset', 'Lint'];
// The kinds of run that show a suite ran on the content it covers.
const SUITE_KINDS = ['Subset', 'Lint'];
const MAX_ITEMS = 15;

// Keep source lines for diagnostics. A missing heading differs from an empty section.
export function sectionLines(text, title) {
  const lines = text.split(/\r?\n/);
  const heading = new RegExp(`^##\\s+${title}\\b`, 'i');
  const start = lines.findIndex((l) => heading.test(l));
  if (start < 0) return null;
  const end = lines.findIndex((l, i) => i > start && /^#{1,2}\s/.test(l));
  return lines.slice(start + 1, end < 0 ? undefined : end).map((text, i) => ({ text, line: start + i + 2 }));
}

export function section(text, title) {
  return sectionLines(text, title)?.map((row) => row.text).join('\n') ?? '';
}

export function frontmatterStatus(text) {
  return text.match(/^---\r?\n[\s\S]*?^status:\s*(\S+)/m)?.[1] ?? 'missing';
}

export function checklist(text, title) {
  return (sectionLines(text, title) ?? []).flatMap(({ text, line }) => {
    const item = text.match(/^\s*[-*]\s*\[([ xX])\]\s*(.*)$/);
    return item ? [{ line, done: item[1] !== ' ', postDeploy: title === 'Acceptance criteria' && /\(post-deploy/i.test(item[2]) }] : [];
  });
}

export function criteria(planText) {
  const items = checklist(planText, 'Acceptance criteria');
  const pre = items.filter((c) => !c.postDeploy);
  return { pre: pre.length, preDone: pre.filter((c) => c.done).length, post: items.length - pre.length };
}

export function normalizePath(p) {
  return p.trim().replace(/^`|`$/g, '').replace(/\\/g, '/').replace(/^\.\//, '');
}

// An item that says there is nothing to report, or only confirms that the work is fine: not a finding.
const NO_FINDING = /^(none|n\/a|nothing|\(or "none"\)|no (defect|problem|issue|bug|finding)s?\b|pre-existing changes\b.*\buntouched\b)/i;

// The findings under a "Side findings" heading: one per top-level list item, without "none" and
// "no defect found" lines.
export function findingItems(text) {
  return section(text, 'Side findings')
    .split('\n')
    .map((l) => l.match(/^[-*]\s+(.+)$/)?.[1]?.trim())
    .filter((item) => item && !NO_FINDING.test(item));
}

// A line that says the check does not exist, such as `- Lint: none, no linter is configured`.
const NOT_RUN = /^[\s*`]*(none|n\/a|not (configured|applicable|run)|no (linter|lint|suite|tests?)\b|skipped)/i;
const RUN_LINE = /^\s*[-*]\s*[*`]*(Red|Green|Subset|Lint)[*`]*(?:\s*\([^)]*\))?\s*:(.*)$/i;
export const TEST_RUNS_HEADING = /^[ \t]*(?:#{3,6}[ \t]*)?(?:\*\*Test runs:?\*\*|Test runs)[ \t]*:?[ \t]*(?=\r?$)/im;

// The wrapper can add evidence before the implementer has written its own Result.
export function hasTaskResult(resultText) {
  return resultText.split(/\r?\n/).some((line) => line.trim() && !/^\s*Filled in during execution\b/i.test(line)
    && !TEST_RUNS_HEADING.test(line) && !RUN_LINE.test(line));
}

// Run lines look like `- Red: <command> - <outcome>`; the kind may be bold or in backticks, and may carry a
// qualifier in parentheses: `- Subset (infra-unit, `infra/**`): <command> - <outcome>`.
export function testRuns(resultText) {
  const counts = Object.fromEntries(RUN_KINDS.map((k) => [k, 0]));
  for (const line of resultText.split(/\r?\n/)) {
    const m = line.match(RUN_LINE);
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

export function resolveBase(root, requested) {
  const candidates = requested ? [requested] : [spawnSync('git', ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim(), 'main'];
  const base = candidates.find((ref) => ref && spawnSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd: root }).status === 0);
  if (!base) throw new Error(`base ${requested ?? 'origin/HEAD or main'} not found; pass --base <ref>`);
  return base;
}

export function changedFiles(root, base) {
  const lists = [
    git(root, ['diff', '--no-renames', '--name-only', `${base}...HEAD`]),
    git(root, ['diff', '--no-renames', '--name-only', '--cached']),
    git(root, ['diff', '--no-renames', '--name-only']),
    git(root, ['ls-files', '--others', '--exclude-standard']),
  ];
  return [...new Set(lists.flatMap((l) => l.split('\n').map((f) => f.trim()).filter(Boolean)))].sort();
}

// The suites map the explorer wrote under "Test suites" in discovery/code.md:
//   - <suite>: <command> - covers `<glob>`, `<glob>`
//   - Shared paths for every suite: `<path>`, `<path>`
// The map ends at the next heading. Validation can report unreadable rows even in a partly valid map.
export function suitesMap(codeText, onInvalid) {
  const lines = (codeText ?? '').split(/\r?\n/);
  const start = lines.findIndex((l) => /^\s*test suites\b/i.test(l));
  const map = { suites: [], shared: [] };
  if (start < 0) return map;
  const ticks = (text) => [...text.matchAll(/`([^`]+)`/g)].map((m) => normalizePath(m[1]));
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^#{1,6}\s/.test(line)) break;
    const shared = line.match(/^\s*[-*]\s*shared paths[^:]*:\s*(.*)$/i);
    if (shared) {
      map.shared = ticks(shared[1]);
      if (!map.shared.length && !/^none\b/i.test(shared[1])) onInvalid?.(i + 1, 'shared');
      continue;
    }
    const suite = line.match(/^\s*[-*]\s*`?([\w][\w.-]*)`?\s*:\s*(.+?)\s+-\s+covers\s+(.+)$/i);
    const [include, omit, ...extra] = suite ? suite[3].split(/\s+-\s+excludes\b/i) : [];
    const covers = include ? ticks(include) : [];
    if (covers.length) {
      const entry = { name: suite[1].toLowerCase(), command: suite[2], covers };
      // Only literal documentation paths inside this suite. Shared inputs
      // always win. Invalid exclusions leave the full suite in scope.
      if (omit !== undefined) {
        const files = ticks(omit);
        if (!extra.length && /^\s*`[^`]+`(?:\s*,\s*`[^`]+`)*\s*\.?\s*$/.test(omit)
            && files.every((file) => /\.md$/i.test(file) && !/[*?]|(^|\/)\.\.(\/|$)/.test(file) && matchesAny(covers, file))) {
          entry.excludes = files;
        } else onInvalid?.(i + 1, 'excludes');
      }
      map.suites.push(entry);
    }
    else if (/^\s*[-*]\s|\s+-\s+covers\s+/i.test(line)) onInvalid?.(i + 1, 'suite');
  }
  return map;
}

// `a/**` is a folder and everything below it, `*` stays inside one folder, `<module>` is one folder name.
export function globToRegExp(glob) {
  const g = glob.endsWith('/') ? `${glob}**` : glob;
  let re = '';
  for (let i = 0; i < g.length; ) {
    if (g.startsWith('**/', i)) {
      re += '(?:.*/)?';
      i += 3;
    } else if (g.startsWith('**', i)) {
      re += '.*';
      i += 2;
    } else if (g[i] === '*') {
      re += '[^/]*';
      i++;
    } else if (g[i] === '?') {
      re += '[^/]';
      i++;
    } else if (g[i] === '<' && g.indexOf('>', i) > i) {
      re += '[^/]+';
      i = g.indexOf('>', i) + 1;
    } else {
      re += g[i].replace(/[.+^${}()|[\]\\]/g, '\\$&');
      i++;
    }
  }
  return new RegExp(`^${re}$`);
}

export const matchesAny = (globs, file) => globs.some((g) => globToRegExp(g).test(file));

// A short hash of the content of the given files: a run recorded with it is stale once the content differs.
export function fingerprint(root, files) {
  const hash = crypto.createHash('sha1');
  for (const file of [...files].sort()) {
    const full = path.join(root, file);
    const content = fs.existsSync(full) && fs.statSync(full).isFile() ? crypto.createHash('sha1').update(fs.readFileSync(full)).digest('hex') : 'absent';
    hash.update(`${file}\0${content}\n`);
  }
  return hash.digest('hex').slice(0, 16);
}

// The changed files a suite covers: its own paths and the shared paths of the map.
export const suiteFiles = (map, suite, changed) => changed.filter((file) =>
  matchesAny(map.shared, file) || (matchesAny(suite.covers, file) && !suite.excludes?.includes(file)));

export function suiteFingerprint(root, map, suiteName, changed) {
  const suite = map.suites.find((s) => s.name === suiteName);
  if (!suite) return null;
  const inputs = fingerprint(root, suiteFiles(map, suite, changed));
  return crypto.createHash('sha256').update(JSON.stringify([suite, map.shared, inputs])).digest('hex').slice(0, 16);
}

// For each suite that covers a file of `files` (every suite, for a shared path): was it run on the current
// content? status is ok, missing (no Subset or Lint run recorded with --suite) or stale (the files changed
// after its last run). A failed run still counts as run: whether it may fail is the verifier's call.
export function suiteCoverage(root, map, files, changed, ledger) {
  return map.suites.flatMap((suite) => {
    const sharedHit = files.filter((f) => matchesAny(map.shared, f));
    const covered = suiteFiles(map, suite, files);
    if (!covered.length) return [];
    const last = ledger.filter((e) => Number.isInteger(e.task) && e.suite === suite.name && SUITE_KINDS.includes(e.kind)).at(-1) ?? null;
    const stale = last?.unstable || (last?.fp && last.fp !== suiteFingerprint(root, map, suite.name, changed));
    return [{ suite: suite.name, files: covered, shared: sharedHit.length > 0, last, status: !last ? 'missing' : stale ? 'stale' : 'ok' }];
  });
}

// The files a task's "Result" lists under `Changed files:` (a list, or `none` on the line itself); null when
// the task has no such line.
export function recordedChangedFiles(resultText) {
  const lines = resultText.split(/\r?\n/);
  const at = lines.findIndex((l) => /^\s*[*_]*changed files[*_]*\s*:/i.test(l));
  if (at < 0) return null;
  const files = [];
  for (const line of lines.slice(at + 1)) {
    const m = line.match(/^\s*[-*]\s*(?:`([^`]+)`|(\S+))/);
    if (!m) break;
    files.push(normalizePath(m[1] ?? m[2]));
  }
  return files;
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

// New tasks use "None". Older tasks also describe their verification in the Tests section.
function testPlan(text) {
  const body = section(text ?? '', 'Tests').trim().replace(/^[-*]\s+/, '');
  if (!body) return 'unspecified';
  return /^(?:none|n\/a|not applicable|no (?:new )?(?:code )?tests?)\b/i.test(body) && !/^\s*[-*]\s+/m.test(body) ? 'none' : 'new';
}

export function writesTests(text) {
  return testPlan(text) === 'new';
}

// What a task's "Test runs" claim that the ledger does not back: a kind with no run.mjs run for the task,
// a Red that never failed, a Green that never passed.
export function runEvidence(task, ledger) {
  const mine = ledger.filter((e) => e.task === task.n && !e.unstable);
  const expectedRed = (e) => e.kind === 'Red' && Number.isInteger(e.exit) && e.exit > 0
    && !e.setupError && !e.reproduction && ![126, 127, 9009].includes(e.exit);
  const problems = RUN_KINDS.filter((kind) => task.runs[kind]).flatMap((kind) => {
    const runs = mine.filter((e) => e.kind === kind);
    if (!runs.length) return [`${kind} is recorded, but run.mjs has no ${kind} run for this task`];
    if (kind === 'Red' && runs.every((e) => e.exit === 0)) return ['Red is recorded, but every Red run through run.mjs passed'];
    if (kind === 'Red' && !runs.some(expectedRed)) return ['Red needs an expected test failure, not setup errors or late reproductions'];
    if (kind === 'Green' && runs.every((e) => e.exit !== 0)) return ['Green is recorded, but every Green run through run.mjs failed'];
    return [];
  });
  // Legacy docs tasks could record an existing suite as Green before checking the old text.
  // Keep checking the evidence for every recorded kind. Only the TDD order is inapplicable.
  if (task.runs.Red && task.runs.Green && mine.some(expectedRed)) {
    const firstRed = mine.findIndex(expectedRed);
    const docsOnly = task.changed?.length && task.changed.every((file) => /\.md$/i.test(file))
      && testPlan(task.text) === 'none';
    const firstGreen = mine.findIndex((e) => e.kind === 'Green' && e.exit === 0);
    if (firstGreen >= 0 && firstGreen < firstRed) {
      const check = mine[firstRed].command;
      const verified = docsOnly && check && mine.slice(firstRed + 1).some((e) =>
        e.kind === 'Green' && e.exit === 0 && e.command === check);
      if (!verified) problems.push('Green passed before Red failed');
    }
  }
  return problems;
}

// How many runs of each kind the ledger holds for a task.
export function ledgerCounts(task, ledger) {
  const mine = ledger.filter((e) => e.task === task.n);
  return Object.fromEntries(RUN_KINDS.map((k) => [k, mine.filter((e) => e.kind === k).length]));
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
      return { n, text, result, status: frontmatterStatus(text), runs: testRuns(result), rules: rulesApplied(result), changed: recordedChangedFiles(result) };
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
  const tasks = readTasks(root, ticket).map((t) => ({ ...t, evidence: runEvidence(t, ledger), ledgerRuns: ledgerCounts(t, ledger) }));

  const base = resolveBase(root, requestedBase);
  const changed = changedFiles(root, base);
  const preExisting = changed.filter((f) => mentions(baseline, f));
  const ticketFiles = changed.filter((f) => !preExisting.includes(f));
  const unmentioned = ticketFiles.filter((f) => !tasks.some((t) => mentions(t.text, f)));
  const map = suitesMap(read('discovery/code.md'));
  const coverage = map.suites.length ? suiteCoverage(root, map, ticketFiles, changed, ledger) : null;

  const rulesModule = await loadRulesModule(root);
  const gaps = rulesModule ? [] : null;
  const ruleReviews = [];
  if (rulesModule) {
    for (const file of ticketFiles.filter((f) => fs.existsSync(path.join(root, f)))) {
      const { matched, reviews } = rulesModule.resolveRules([file], rulesModule.rules, root);
      const expected = matched.map((r) => r.name);
      ruleReviews.push(...reviews);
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
    entries: ledger,
    map,
    changed,
    ticketFiles,
    preExisting,
    unmentioned,
    coverage,
    gaps,
    ruleReviews,
    committed: git(root, ['diff', '--shortstat', `${base}...HEAD`]).trim() || 'no committed changes',
    uncommitted: git(root, ['diff', '--shortstat', 'HEAD']).trim(),
    untracked: git(root, ['ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean).length,
  };
}

export function gapLine(gap) {
  const show = (names) => names.join('; ') || 'none';
  return gap.task === null ? `- no task records \`${gap.file}\`: script ${show(gap.expected)}` : `- task ${gap.task} \`${gap.file}\`: script ${show(gap.expected)}; task ${show(gap.recorded)}`;
}

// One line per suite that covers a changed file: what is missing or stale, or when it last ran.
export function coverageLine(c) {
  const files = `${c.files.slice(0, 3).map((f) => `\`${f}\``).join(', ')}${c.files.length > 3 ? `, ... ${c.files.length} files` : ''}`;
  const why = `${c.shared ? 'shared path' : 'covers'}: ${files}`;
  if (c.status === 'missing') return `- ${c.suite}: NO RUN; record a Subset or Lint run with \`run.mjs --suite ${c.suite}\` (${why})`;
  if (c.status === 'stale') return `- ${c.suite}: STALE; the files it covers changed after its last run at ${c.last.ts} (${why})`;
  return `- ${c.suite}: ok; ${c.last.kind} at ${c.last.ts}, exit ${c.last.exit}`;
}

export const coverageGaps = (coverage) => (coverage ?? []).filter((c) => c.status !== 'ok');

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
        const ledgered = RUN_KINDS.filter((k) => t.ledgerRuns[k]).map((k) => `${k} ${t.ledgerRuns[k]}`).join(', ');
        return `- task ${t.n}: status ${t.status}; runs ${runs}${missing.length ? ` (none: ${missing.join(', ')})` : ''}; ledger ${ledgered || 'none'}; rules recorded for ${t.rules.size} files`;
      }),
    ),
    '',
    `## Runs without ledger evidence (${f.ledger} runs in ledger.jsonl)`,
    ...list(f.tasks.flatMap((t) => t.evidence.map((e) => `- task ${t.n}: ${e}`))),
    '',
    '## Suite coverage (suites that cover a changed file; times are UTC)',
    ...(f.coverage === null ? ['- not checked: no "Test suites" map with `covers` paths in discovery/code.md'] : f.coverage.length ? list(f.coverage.map(coverageLine)) : ['- no changed file is under a suite of the map']),
    '',
    '## Rule-name gaps',
    ...(f.gaps ? list(f.gaps.map(gapLine)) : ['- not checked: .ai-bootstrap/rules.mjs not found']),
    ...(f.ruleReviews.length ? ['', '## Rule applicability for review', ...list(f.ruleReviews.map((note) => `- ${note}`))] : []),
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
