import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { criteria, mentions, rulesApplied, section, testRuns } from '../profiles/sdlc/skills/sdlc-preflight/facts.mjs';

const FACTS = path.join(import.meta.dirname, '..', 'profiles', 'sdlc', 'skills', 'sdlc-preflight', 'facts.mjs');
const RULES = path.join(import.meta.dirname, '..', 'profiles', 'sdlc', 'agents', 'scripts', 'rules.mjs');
const FAKE_RULES = path.join(import.meta.dirname, 'fixtures', 'fake-rules.json');

describe('facts parsers', () => {
  it('section returns the text under a level-2 heading, sub-headings included', () => {
    const text = '# T\n\n## Result\nDone.\n### Test runs\n- Red: x\n\n## Side findings\nnone';
    assert.equal(section(text, 'Result'), 'Done.\n### Test runs\n- Red: x\n');
    assert.equal(section(text, 'Missing'), '');
  });

  it('criteria counts checked pre-deploy items and post-deploy items apart', () => {
    const plan = '## Acceptance criteria\n- [x] a\n- [ ] b\n- [ ] (post-deploy, checked by the developer) c\n\n## Risks\n- [ ] not a criterion';
    assert.deepEqual(criteria(plan), { pre: 2, preDone: 1, post: 1 });
  });

  it('testRuns counts each run kind, plain, bold or in backticks', () => {
    const result = '- Red: `pytest t` - 1 failed\n- **Green**: `pytest t` - 1 passed\n- `Subset: pytest a - 3 passed`\n- `Subset: pytest b - 2 passed`\nRed text in prose';
    assert.deepEqual(testRuns(result), { Red: 1, Green: 1, Subset: 2, Lint: 0 });
  });

  it('testRuns does not count a line that says the check does not exist', () => {
    const result = '- Lint: none, no linter is configured\n- Lint: `not configured`\n- Subset: n/a (docs only)\n- Lint: `ruff check src` - clean';
    assert.deepEqual(testRuns(result), { Red: 0, Green: 0, Subset: 0, Lint: 1 });
  });

  it('rulesApplied reads the list under "Rules applied" until the next non-list line', () => {
    const result = 'Rules applied (from `rules.mjs --names`):\n- `src/a.py`: python; Python-Logging\n- docs/x.md: none\n\nTest runs:\n- Red: x - 1 failed';
    assert.deepEqual([...rulesApplied(result)], [
      ['src/a.py', ['python', 'python-logging']],
      ['docs/x.md', []],
    ]);
  });

  it('mentions matches a path only as a whole', () => {
    assert.ok(mentions('changed `src/a.py`.', 'src/a.py'));
    assert.ok(mentions(' M src/a.py\n', 'src/a.py'));
    assert.ok(!mentions('src/a.pyi', 'src/a.py'));
    assert.ok(!mentions('pkg/src/a.py', 'src/a.py'));
    assert.ok(!mentions('data.py', 'a.py'));
  });
});

describe('facts.mjs process', () => {
  let root;
  const git = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root, encoding: 'utf8' });
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  const run = (args) => spawnSync(process.execPath, [FACTS, ...args], { cwd: root, encoding: 'utf8' });

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-bootstrap-facts-'));
    git('init', '-q', '-b', 'main');
    write('.gitignore', '.sdlc/\n');
    write('.ai-bootstrap/rules.json', fs.readFileSync(FAKE_RULES, 'utf8'));
    fs.copyFileSync(RULES, path.join(root, '.ai-bootstrap', 'rules.mjs'));
    write('old.py', '');
    git('add', '.');
    git('commit', '-q', '-m', 'base');
    git('switch', '-q', '-c', 'ticket');
    write('src/a.py', 'x = 1\n');
    write('docs/a.md', 'text\n');
    git('add', '.');
    git('commit', '-q', '-m', 'ticket');
    write('notes.txt', 'untracked\n');
    write('stray.txt', 'pre-existing\n');
    write('.sdlc/42/discovery/code.md', '## Baseline state\n`git status --short`: ?? stray.txt\n');
    write('.sdlc/42/plan.md', '---\nticket: 42\nstatus: approved\n---\n\n## Acceptance criteria\n- [x] a\n- [ ] b\n- [ ] (post-deploy) c\n');
    write(
      '.sdlc/42/tasks/task1.md',
      '---\nticket: 42\ntask: 1\nstatus: done\n---\n\n## Result\nChanged `src/a.py`, `docs/a.md`.\n\nRules applied (from `rules.mjs --names`):\n- `src/a.py`: fake-python\n- `docs/a.md`: fake-docs\n\nTest runs:\n- Red: `t` - 1 failed\n- Green: `t` - 1 passed\n- Subset: `t` - 3 passed\n\n## Side findings\nnone\n',
    );
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('prints the plan, diff, task and rule facts and flags only the exceptions', () => {
    const result = run(['42']);
    assert.equal(result.status, 0, result.stderr);
    const out = result.stdout;
    assert.match(out, /^# Preflight facts: ticket 42, base main$/m);
    assert.match(out, /^Plan: status approved; pre-deploy criteria 1 of 2 checked; post-deploy criteria 1$/m);
    assert.match(out, /^Diff main\.\.\.HEAD: 2 files changed/m);
    assert.match(out, /^Changed files: 3 \(plus 1 listed in "Baseline state", not checked\)$/m);
    assert.match(out, /^- task 1: status done; runs Red 1, Green 1, Subset 1, Lint 0 \(none: Lint\); ledger none; rules recorded for 2 files$/m);
    assert.match(out, /^- task 1 `src\/a\.py`: script fake-python; fake-data; task fake-python$/m);
    assert.doesNotMatch(out, /docs\/a\.md`: script/, 'a matching record is not a gap');
    assert.match(out, /## Changed files no task mentions\n- `notes\.txt`\n/);
    assert.doesNotMatch(out, /stray\.txt/, 'baseline files are not reported');
    assert.ok(out.split('\n').length < 80);
  });

  it('reports a changed file with rules that no task records', () => {
    write('lib/b.py', '');
    const out = run(['42']).stdout;
    assert.match(out, /^- no task records `lib\/b\.py`: script fake-python; fake-data$/m);
    assert.match(out, /^- `lib\/b\.py`$/m);
  });

  it('says the rule names were not checked when rules.mjs is missing', () => {
    fs.rmSync(path.join(root, '.ai-bootstrap'), { recursive: true });
    const result = run(['42']);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /^- not checked: \.ai-bootstrap\/rules\.mjs not found$/m);
  });

  it('accepts an explicit base and fails for an unknown one', () => {
    assert.match(run(['42', '--base', 'main']).stdout, /base main$/m);
    const bad = run(['42', '--base', 'nope']);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /base nope not found/);
  });

  it('fails with a message for a missing ticket folder or no ticket', () => {
    assert.match(run(['7']).stderr, /no ticket folder \.sdlc\/7\//);
    const usage = run([]);
    assert.equal(usage.status, 1);
    assert.match(usage.stderr, /usage:/);
  });
});
