import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { install } from '../src/installer.js';
import { findingItems, globToRegExp, recordedChangedFiles, section, suitesMap, testRuns } from '../profiles/sdlc/skills/sdlc-preflight/facts.mjs';

// Suite coverage and freshness, the explorer checks, the findings count, the `cd` note and SDLC_HOOKS_SKIP,
// as installed for Claude Code.
let root;
let hook;
let status;

const git = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root, encoding: 'utf8' });
const write = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const doc = (state, body = '') => `---\nticket: 42\nstatus: ${state}\n---\n\n${body}`;
const env = (extra = {}) => ({ CLAUDE_PROJECT_DIR: root, ...extra });
const event = (name, input, extra) => hook.run(name, { cwd: root, hook_event_name: name, ...input }, env(extra));
const stop = (agent_type, agent_id = `${agent_type}-1`) => event('SubagentStop', { agent_type, agent_id });
const start = (agent_type, agent_id = `${agent_type}-1`) => event('SubagentStart', { agent_type, agent_id });
const runMjs = (...args) => spawnSync(process.execPath, ['.claude/skills/sdlc-implement/run.mjs', ...args], { cwd: root, encoding: 'utf8' });
const facts = () => spawnSync(process.execPath, ['.claude/skills/sdlc-preflight/facts.mjs', '42'], { cwd: root, encoding: 'utf8' }).stdout;
const names = (file) => spawnSync(process.execPath, ['.ai-bootstrap/rules.mjs', '--names', file], { cwd: root, encoding: 'utf8' }).stdout.trim();
const repomap = (...args) => spawnSync(process.execPath, ['.claude/skills/sdlc-discovery/repomap.mjs', ...args], { cwd: root, encoding: 'utf8' });
const validate = (stage) => {
  const dir = path.join(root, '.sdlc');
  const snapshot = () => fs.readdirSync(dir, { recursive: true }).sort().map((name) => {
    const file = path.join(dir, name);
    const stat = fs.statSync(file);
    return [name, stat.mtimeMs, stat.isFile() && fs.readFileSync(file)];
  });
  const before = snapshot();
  const result = spawnSync(process.execPath, ['.ai-bootstrap/hooks/validate.mjs', stage, '42'], { cwd: root, encoding: 'utf8' });
  assert.deepEqual(snapshot(), before, 'validation leaves artifacts, stamps and hook state untouched');
  return result;
};
const ledger = () => read('.sdlc/42/ledger.jsonl').trim().split('\n').map((l) => JSON.parse(l));

const SUITES = [
  'Test suites (one line each):',
  '- unit: `pytest` - covers `src/**`',
  '- lint: `ruff check src` - covers `src/**`. Not run here.',
  '- web: `npm test` - covers `web/**`',
  '- Shared paths for every suite: `pyproject.toml`',
].join('\n');
const codeDoc = (map = SUITES) => doc('done', `## How the project works\n${map}\n\n## Baseline state\n\`pytest\` - 3 passed.\n`);
const task = (status, result = '') =>
  `---\nticket: 42\ntask: 1\nstatus: ${status}\ndepends_on: []\n---\n\n# Task 1: export\n\n## Tests (written first)\n- \`test_a.py\`: export returns rows\n\n## Done when\n- [ ] works\n\n## Result\n${result}\n\n## Side findings\nnone\n`;
const result = (changed = '- src/a.py', runs = '- Red: `t` - 1 failed\n- Green: `t` - 1 passed\n- Subset (unit): `t` - ok\n- Lint (lint): `t` - ok') =>
  `Done.\n\nChanged files:\n${changed}\n\nRules applied (from rules.mjs --names):\n- ${names('src/a.py')}\n\nTest runs:\n${runs}\n`;
const entry = (kind, exit, suite, fp) => `${JSON.stringify({ ts: '2026-12-09T10:00:00.000Z', task: 1, kind, ...(suite ? { suite } : {}), ...(fp ? { fp } : {}), command: 't', exit, last: '' })}\n`;
const writeLedger = (...lines) => write('.sdlc/42/ledger.jsonl', lines.join(''));
const allSuites = () => writeLedger(entry('Red', 1), entry('Green', 0), entry('Subset', 0, 'unit'), entry('Lint', 0, 'lint'));

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-coverage-'));
  git('init', '-q', '-b', 'main');
  write('.gitignore', '.sdlc/\n');
  install({ cwd: root, profiles: ['sdlc'], targets: ['claude'] });
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  git('switch', '-q', '-c', 'feat/42-export');
  write('src/a.py', 'def export():\n    return []\n');
  write('.sdlc/42/discovery/code.md', codeDoc());
  write('.sdlc/42/plan.md', doc('approved', '## Acceptance criteria\n- [ ] export works\n'));
  write('.sdlc/42/tasks/task1.md', task('in-progress'));
  hook = await import(pathToFileURL(path.join(root, '.ai-bootstrap/hooks/sdlc-hook.mjs')).href);
  status = await import(pathToFileURL(path.join(root, '.claude/skills/sdlc/status.mjs')).href);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('facts parsers', () => {
  it('excludes only declared independent docs and invalidates a changed suite definition', async () => {
    const { suiteCoverage, suiteFingerprint } = await import('../profiles/sdlc/skills/sdlc-preflight/facts.mjs');
    const map = suitesMap('Test suites:\n- paint: pytest paint - covers `paint/**`, `shared/**` - excludes `shared/README.md`\n- docs: build - covers `shared/**`');
    const docs = ['shared/README.md'];
    const changed = [...docs, 'paint/app.py'];
    const coverage = (files, entries = []) => suiteCoverage(root, map, files, changed, entries);
    assert.deepEqual(coverage(docs).map(c => c.suite), ['docs']);
    const entries = [{ task: 1, kind: 'Subset', suite: 'paint', fp: suiteFingerprint(root, map, 'paint', changed) }];
    write(docs[0], 'new docs');
    assert.equal(coverage(changed, entries)[0].status, 'ok');
    assert.equal(coverage(['shared/lib.py']).length, 2);
    map.suites[0].command = 'new command';
    assert.equal(coverage(changed, entries)[0].status, 'stale');
    const invalid = [];
    const unsafe = suitesMap('Test suites:\n- app: test - covers `shared/**` - excludes `**`', n => invalid.push(n));
    assert.deepEqual(invalid, [2]);
    assert.equal(suiteCoverage(root, unsafe, docs, docs, []).length, 1);
  });
  it('counts run lines with a qualifier after the kind, as task 4 of ticket 100 wrote them', () => {
    const text = [
      '- Subset (backend-unit, `backend/bedrock/**`): `(cd backend/bedrock && pytest)` - 156 passed',
      '- **Lint** (ruff, `infra/**`): `ruff check infra` - All checks passed',
      '- Red: `pytest a` - 1 failed',
      '- Subset (frontend): none, no suite',
    ].join('\n');
    assert.deepEqual(testRuns(text), { Red: 1, Green: 0, Subset: 1, Lint: 1 });
  });

  it('reads the suites map: suites, their paths and the shared paths', () => {
    const map = suitesMap(`## How\nTest suites (one line each):\n${SUITES.split('\n').slice(1).join('\n')}\n\n## Baseline state\n- other: \`x\` - covers \`not/in/the/map\`\n`);
    assert.deepEqual(map.suites.map((s) => [s.name, s.covers]), [['unit', ['src/**']], ['lint', ['src/**']], ['web', ['web/**']]]);
    assert.deepEqual(map.shared, ['pyproject.toml']);
    assert.deepEqual(suitesMap('no map here'), { suites: [], shared: [] });
  });

  it('matches paths against the globs of the map', () => {
    const hit = (glob, file) => globToRegExp(glob).test(file);
    assert.ok(hit('infra/**', 'infra/app.py') && hit('infra/**', 'infra/tests/a/b.py') && !hit('infra/**', 'infra2/app.py'));
    assert.ok(hit('backend/<module>/**', 'backend/paint/handler.py') && !hit('backend/<module>/**', 'backend/x.py'));
    assert.ok(hit('**/*.py', 'a.py') && hit('**/*.py', 'src/deep/a.py') && !hit('*.py', 'src/a.py'));
    assert.ok(hit('infra/requirements.txt', 'infra/requirements.txt') && !hit('infra/requirements.txt', 'infra/requirements-dev.txt'));
    assert.ok(hit('frontend/', 'frontend/src/a.js'));
  });

  it('reads the changed files a task lists', () => {
    assert.deepEqual(recordedChangedFiles('Changed files:\n- `infra/a.py`\n- infra/b.py - new\n\nTest runs:\n- Lint: x'), ['infra/a.py', 'infra/b.py']);
    assert.deepEqual(recordedChangedFiles('Changed files: none.\n\nTest runs:'), []);
    assert.equal(recordedChangedFiles('Changed `a.py`.'), null);
  });

  it('leaves out "none" and "no defect found" from the side findings', () => {
    const text = '## Side findings\n- No defect found in the code by any run.\n- Pre-existing changes in the working copy: untouched.\n- none\n- The README names a removed flag.\n';
    assert.deepEqual(findingItems(text), ['The README names a removed flag.']);
    assert.deepEqual(findingItems(section('## Side findings\nnone\n', 'Side findings')), []);
  });
});

describe('run.mjs --suite', () => {
  it('records the suite with a fingerprint, and the fact sheet turns stale once the files change', () => {
    assert.equal(runMjs('Subset', '--task', '1', '--suite', 'unit', '--', 'node -e "0"').status, 0);
    const [line] = ledger();
    assert.equal(line.suite, 'unit');
    assert.match(line.fp, /^[0-9a-f]{16}$/);
    assert.match(facts(), /^- unit: ok; Subset at .+Z, exit 0$/m);
    assert.match(facts(), /^- lint: NO RUN; record a Subset or Lint run with `run\.mjs --suite lint`/m);
    write('src/a.py', 'def export():\n    return [1]\n');
    assert.match(facts(), /^- unit: STALE; the files it covers changed after its last run at .+Z/m);
  });

  it('warns about a suite the map does not have and records it without a fingerprint', () => {
    const out = runMjs('Subset', '--task', '1', '--suite', 'nope', '--', 'node -e "0"');
    assert.match(out.stderr, /suite "nope" is not in the "Test suites" map of discovery\/code\.md \(unit, lint, web\)/);
    assert.deepEqual([ledger()[0].suite, ledger()[0].fp], ['nope', undefined]);
  });

  it('prints the line to copy with the suite as the qualifier the fact sheet reads', () => {
    const out = runMjs('Lint', '--task', '1', '--suite', 'lint', '--', 'node -e "console.log(\'clean\')"');
    assert.match(out.stderr, /^- Lint \(lint\): `node -e .+` - exit 0: clean$/m);
  });
});

describe('implementer stop: suite coverage', () => {
  it('sends it back while a suite that covers a changed file has no run, and lets it through after', async () => {
    write('.sdlc/42/tasks/task1.md', task('in-progress', result()));
    writeLedger(entry('Red', 1), entry('Green', 0), entry('Subset', 0), entry('Lint', 0));
    const { reason } = await stop('sdlc-implementer');
    assert.match(reason, /covered by suites with no fresh run/);
    assert.match(reason, /- unit: NO RUN; .*covers: `src\/a\.py`/);
    assert.match(reason, /- lint: NO RUN/);
    assert.doesNotMatch(reason, /- web:/, 'web covers no changed file');
    allSuites();
    assert.equal(await stop('sdlc-implementer', 'sdlc-implementer-2'), null);
  });

  it('asks for every suite when the task changed a shared path', async () => {
    write('pyproject.toml', '[tool]\n');
    write('.sdlc/42/tasks/task1.md', task('in-progress', result('- pyproject.toml')));
    allSuites();
    const { reason } = await stop('sdlc-implementer');
    assert.match(reason, /- web: NO RUN; .*shared path: `pyproject\.toml`/);
    assert.doesNotMatch(reason, /- unit:/);
  });

  it('treats a run on older content as stale', async () => {
    write('.sdlc/42/tasks/task1.md', task('in-progress', result()));
    writeLedger(entry('Red', 1), entry('Green', 0), entry('Subset', 0, 'unit', '0000000000000000'), entry('Lint', 0, 'lint'));
    assert.match((await stop('sdlc-implementer')).reason, /- unit: STALE; the files it covers changed after its last run/);
  });

  it('checks nothing for a task that lists no changed files, and keeps the reason of a block', async () => {
    write('.sdlc/42/tasks/task1.md', task('in-progress', result().replace('Changed files:\n- src/a.py', 'Changed `src/a.py`.')));
    allSuites();
    assert.equal(await stop('sdlc-implementer'), null);
    write('.sdlc/42/tasks/task1.md', task('in-progress', result()));
    writeLedger(entry('Red', 1), entry('Green', 0), entry('Subset', 0), entry('Lint', 0));
    await stop('sdlc-implementer', 'sdlc-implementer-2');
    const state = JSON.parse(read('.sdlc/42/tmp/hook-state.json'));
    assert.match(state.reasons['implementer:task1'][0], /covered by suites with no fresh run/);
  });
});

describe('verifier launch: suite coverage', () => {
  const launch = () => event('PreToolUse', { tool_name: 'Agent', tool_input: { subagent_type: 'sdlc-verifier', description: 'd', prompt: 'Preflight for .sdlc/42/.' } });

  beforeEach(() => write('.sdlc/42/tasks/task1.md', task('done', result())));

  it('is denied while a suite that covers a changed file has no run, and allowed after', async () => {
    writeLedger(entry('Red', 1), entry('Green', 0), entry('Subset', 0, 'unit'));
    const reason = (await launch()).hookSpecificOutput.permissionDecisionReason;
    assert.match(reason, /preflight would fail: suite lint: NO RUN/);
    assert.match(reason, /task 1 Lint is recorded/);
    assert.doesNotMatch(reason, /suite unit/);
    assert.match(reason, /SDLC_HOOKS_SKIP=verifier-launch/);
    allSuites();
    assert.equal(await launch(), null);
  });

  it('lists every suite for a changed shared path', async () => {
    write('pyproject.toml', '[tool]\n');
    allSuites();
    assert.match((await launch()).hookSpecificOutput.permissionDecisionReason, /suite web: NO RUN; .*shared path: `pyproject\.toml`/);
  });

  it('can be skipped for this one check only', async () => {
    writeLedger(entry('Red', 1), entry('Green', 0), entry('Subset', 0, 'unit'));
    assert.equal(await hook.run('PreToolUse', { cwd: root, tool_name: 'Agent', tool_input: { subagent_type: 'sdlc-verifier', prompt: '.sdlc/42/' } }, env({ SDLC_HOOKS_SKIP: 'verifier-launch' })), null);
  });

  it('shows the suite coverage and the recorded times to the reviewer', async () => {
    writeLedger(entry('Red', 1), entry('Green', 0), entry('Subset', 0, 'unit'));
    const context = (await start('sdlc-reviewer')).hookSpecificOutput.additionalContext;
    assert.match(context, /Do not run a suite that is ok again/);
    assert.match(context, /^- unit: ok; Subset at 2026-12-09T10:00:00\.000Z, exit 0$/m);
    assert.match(context, /^- lint: NO RUN/m);
  });
});

describe('explorer', () => {
  const explorerDoc = ({ places = '- `src/a.py:1` - export()\n- `src/new.py` - new file', findings = '- the README names a removed flag', map = SUITES, skip = [] } = {}) =>
    doc('done', [
      ['How the project works', `Python.\n${map}`],
      ['Baseline state', '`pytest` - 3 passed. `git status --short`: clean'],
      ['External configuration', 'Not checked.'],
      ['Places to change', places],
      ['Docs and conventions', 'None found.'],
      ['Related code', '- `src/b.py:3` - caller'],
      ['Tests', 'tests/'],
      ['Risks and questions', 'none'],
      ['Side findings', findings],
    ].filter(([title]) => !skip.includes(title)).map(([title, body]) => `## ${title}\n${body}\n`).join('\n'));

  // The explorer's code map for src/a.py: an entry, then the stamp that makes it valid.
  const codeMap = () => {
    write('.sdlc/_repo/map.md', '# Code map\n\n### src\n- paths: `src/**`\nEntry: `export` in `src/a.py`.\n');
    assert.equal(repomap('stamp', 'src').status, 0);
  };

  it('gets the git and line-ending facts at start', async () => {
    write('notes.txt', 'x');
    const context = (await start('sdlc-explorer')).hookSpecificOutput.additionalContext;
    assert.match(context, /^Discovery facts for ticket 42/);
    assert.match(context, /`git status --short` before the ticket \(1 entries\):\n    \?\? notes\.txt\n\s+\?\? src\/a\.py|`git status --short` before the ticket \(2 entries\)/);
    assert.match(context, /core\.autocrlf=/);
    assert.match(context, /About 25 tool calls/);
  });

  it('is sent back for a code.md the later stages cannot use', async () => {
    const old = new Date(Date.now() - 60000);
    fs.utimesSync(path.join(root, '.sdlc/42/discovery/code.md'), old, old);
    await start('sdlc-explorer');
    assert.match((await stop('sdlc-explorer')).reason, /^SDLC hook: your work is not finished yet[\s\S]*code\.md was not rewritten in this run/m);
    write('.sdlc/42/discovery/code.md', explorerDoc({ skip: ['External configuration'], places: '- `src/a.py` - export()', findings: '- a\n- b\n- c\n- d\n- e\n- f', map: 'No map.' }));
    const { reason } = await stop('sdlc-explorer', 'sdlc-explorer-2');
    assert.match(reason, /lacks the sections "External configuration"/);
    assert.match(reason, /"Places to change" item has no `path:line`/);
    assert.match(reason, /no suite line the hooks can read under "Test suites"/);
    assert.match(reason, /"Side findings" has 6 items; keep at most 5/);
  });

  it('locates both discovery defects before handback, even with other readable suites', async () => {
    await start('sdlc-explorer');
    codeMap();
    const file = '.sdlc/42/discovery/code.md';
    const broken = explorerDoc().replace('src/a.py:1` - export()', 'src/a.py` - add export()')
      .replace(' - covers `web/**`', ' — covers web/**').replaceAll('\n', '\r\n');
    write(file, broken);
    const result = validate('discovery');
    assert.equal(result.status, 1);
    const location = (token) => `${file}:${broken.split('\n').findIndex((line) => line.includes(token)) + 1}`;
    assert.ok(result.stderr.includes(location('export()')), result.stderr);
    assert.ok(result.stderr.includes(location('- web:')), result.stderr);
    assert.match(result.stderr, /- `src\/a\.py:\d+`/);
    assert.match(result.stderr, /- unit: `pytest` - covers `src\/\*\*`/);
    const handback = () => event('PreToolUse', { tool_name: 'SubagentHandback', agent_type: 'sdlc-explorer', agent_id: 'sdlc-explorer-1' });
    const denied = (await handback()).hookSpecificOutput;
    assert.equal(denied.permissionDecision, 'deny');
    assert.match(denied.permissionDecisionReason, /check 1 of 2/);
    for (const problem of result.stderr.trim().split(/\r?\n/)) assert.ok(denied.permissionDecisionReason.includes(problem));

    write(file, explorerDoc());
    const fixed = validate('discovery');
    assert.equal(fixed.status, 0, fixed.stderr);
    assert.equal(await handback(), null);
  });

  it('reports an unreadable suite alongside frontmatter, section and map issues', () => {
    const draft = explorerDoc({ skip: ['Tests'], map: 'Test suites:\n- unit: pytest - covers src/**' });
    write('.sdlc/42/discovery/code.md', draft.replace('ticket: 42', 'ticket: 43').replace('status: done', 'status: draft'));
    const { status, stderr } = validate('discovery');
    assert.equal(status, 1);
    assert.match(stderr, /code\.md:2 .*ticket: 42/);
    assert.match(stderr, /code\.md:3 .*status: done/);
    assert.match(stderr, /code\.md:9 .*covers `src\/\*\*`/);
    assert.match(stderr, /## Tests/);
    assert.match(stderr, /_repo\/map\.md does not exist/);
  });

  it('lets a complete code.md through, "no defect found" and a new file included', async () => {
    await start('sdlc-explorer');
    codeMap();
    write('.sdlc/42/discovery/code.md', explorerDoc({ findings: '- No defect found.\n- the README names a removed flag' }));
    assert.equal(await stop('sdlc-explorer'), null);
  });

  it('accepts a project without test suites when code.md says so', async () => {
    await start('sdlc-explorer');
    codeMap();
    write('.sdlc/42/discovery/code.md', explorerDoc({ map: 'Test suites: none, the project has no tests.' }));
    assert.equal(await stop('sdlc-explorer'), null);
  });
});

describe('preflight validation', () => {
  it('reports all open pre-deploy items in both files and permits pending rollout checks', async () => {
    const file = '.sdlc/42/verification/preflight.md';
    const plan = '.sdlc/42/plan.md';
    const report = doc('passed', [
      '## Tasks', '- [ ] Task 1', '## Acceptance criteria', '- [ ] export works', '- [ ] (post-deploy) dashboard',
      '## Tests', 'recorded', '## Extra changes', 'none', '## Post-deploy', '- [ ] rollout', '## Side findings', 'none',
    ].join('\n'));
    write(file, report);
    write(plan, read(plan) + '- [ ] errors handled\n- [ ] (post-deploy, checked by the developer) dashboard\n');
    const result = validate('preflight');
    assert.equal(result.status, 1);
    for (const location of [`${file}:7`, `${file}:9`, `${plan}:7`, `${plan}:8`]) {
      assert.ok(result.stderr.includes(location), result.stderr);
    }
    assert.match(result.stderr, /status: failed/);
    assert.match(result.stderr, /\[x\]/);
    assert.doesNotMatch(result.stderr, /preflight\.md:(10|16)\b|plan\.md:9\b/);
    assert.equal((await stop('sdlc-verifier')).decision, 'block');

    write(file, report.replace('status: passed', 'status: failed'));
    assert.equal(validate('preflight').status, 0, 'an honest failed report is valid');
    write(file, report.replace('[ ] Task', '[x] Task').replace('[ ] export', '[x] export'));
    assert.equal(validate('preflight').status, 1, 'plan checkboxes must also agree');
    write(plan, read(plan).replace('[ ] export', '[x] export').replace('[ ] errors', '[x] errors'));
    const fixed = validate('preflight');
    assert.equal(fixed.status, 0, fixed.stderr);
    assert.equal(await stop('sdlc-verifier'), null);

    write(plan, doc('approved', '## Acceptance criteria\nexport works\n'));
    assert.match(validate('preflight').stderr, /plan\.md has no readable acceptance checklist/);
  });
});

describe('side findings count', () => {
  const finding = (text) => `## Side findings\n- ${text}\n`;

  it('groups the same finding restated by the preflight and counts the groups', () => {
    write('.sdlc/42/tasks/task1.md', task('done').replace('## Side findings\nnone\n', finding('`urlsplit` puts userinfo into `netloc`, so `https://user@example.cloudfront.net` passes the origin check.')));
    write('.sdlc/42/verification/preflight.md', doc('passed', finding('`infra/stage_config.py:40-48` (new in task 1): `urlsplit` puts userinfo into `netloc`, so a user@host origin passes the check.')));
    write('.sdlc/42/verification/final-report-1.md', doc('passed', `${finding('The README names a removed flag.')}- No defect found.\n`));
    assert.equal(status.sideFindings(root, '42').length, 3, 'the raw items without "no defect found"');
    const groups = status.distinctFindings(root, '42');
    assert.equal(groups.length, 2);
    assert.deepEqual(groups[0].also, ['verification/preflight.md']);
    assert.match(status.renderFindings(root, '42'), /^- tasks\/task1\.md \(repeated in verification\/preflight\.md\): `urlsplit`/m);
    assert.match(status.renderStatus(status.ticketStatus(root, '42')), /side findings 2, decisions recorded 0/);
  });

  it('keeps unrelated findings apart, even when they share a topic word', () => {
    write('.sdlc/42/tasks/task1.md', task('done').replace('## Side findings\nnone\n', `${finding('The paint bucket CORS allows every header.')}- The upload queue has no dead-letter queue.\n`));
    assert.equal(status.distinctFindings(root, '42').length, 2);
  });
});

describe('cd note and SDLC_HOOKS_SKIP', () => {
  const bash = (command, input = {}) => event('PreToolUse', { tool_name: 'Bash', tool_input: { command }, ...input });

  it('reminds the orchestrator not to change the working directory', async () => {
    assert.match((await bash('cd src && pytest')).hookSpecificOutput.additionalContext, /do not change the working directory with `cd`/);
    assert.match((await bash('ls && pushd /tmp')).hookSpecificOutput.additionalContext, /do not change the working directory/);
  });

  it('lets a subshell, a subagent and other commands through', async () => {
    assert.equal(await bash('(cd src && pytest)'), null);
    assert.equal(await bash('cd src && pytest', { agent_type: 'sdlc-implementer' }), null);
    assert.equal(await bash('node run.mjs Subset -- "cd x"'), null);
  });

  it('skips one check named in SDLC_HOOKS_SKIP and keeps the others', async () => {
    const write_ = { cwd: root, tool_name: 'Write', tool_input: { file_path: path.join(root, '.sdlc/42/ledger.jsonl'), content: '{}' } };
    assert.equal((await hook.run('PreToolUse', write_, env())).hookSpecificOutput.permissionDecision, 'deny');
    assert.equal(await hook.run('PreToolUse', write_, env({ SDLC_HOOKS_SKIP: 'ledger' })), null);
    assert.equal((await hook.run('PreToolUse', write_, env({ SDLC_HOOKS_SKIP: 'staging, verifier-launch' }))).hookSpecificOutput.permissionDecision, 'deny');
  });

  it('skips a stop check by its name', async () => {
    write('.sdlc/42/tasks/task1.md', task('in-progress'));
    assert.equal((await stop('sdlc-implementer')).decision, 'block');
    assert.equal(await hook.run('SubagentStop', { cwd: root, agent_type: 'sdlc-implementer', agent_id: 'x' }, env({ SDLC_HOOKS_SKIP: 'sdlc-implementer-stop' })), null);
  });
});
