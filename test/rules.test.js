import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { install } from '../src/installer.js';
import { globToRegExp, matchRules, render, renderNames, resolveRules } from '../profiles/sdlc/agents/scripts/rules.mjs';

const SCRIPT = path.join(import.meta.dirname, '..', 'profiles', 'sdlc', 'agents', 'scripts', 'rules.mjs');
const FAKE_RULES = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'fake-rules.json'), 'utf8'));
// The script treats the parent of its own folder as the repository root.
const SCRIPT_ROOT = path.dirname(path.dirname(SCRIPT));

const names = (rules) => rules.map((r) => r.name);

describe('globToRegExp', () => {
  const cases = [
    ['**/*.py', 'a.py', true],
    ['**/*.py', 'a/b/c.py', true],
    ['**/*.py', 'a.pyc', false],
    ['**/*.py', 'a.py/b.txt', false],
    ['*.js', 'a.js', true],
    ['*.js', 'src/a.js', false],
    ['src/**', 'src/a', true],
    ['src/**', 'src/a/b/c', true],
    ['src/**', 'src', false],
    ['src/**', 'other/src/a', false],
    ['a/**/b.md', 'a/b.md', true],
    ['a/**/b.md', 'a/x/y/b.md', true],
    ['a/**/b.md', 'a/x/c.md', false],
    ['*.{ts,tsx}', 'a.ts', true],
    ['*.{ts,tsx}', 'a.tsx', true],
    ['*.{ts,tsx}', 'a.js', false],
    ['{src,lib}/*.js', 'lib/a.js', true],
    ['{src,lib}/*.js', 'test/a.js', false],
    ['a?.md', 'ab.md', true],
    ['a?.md', 'a/.md', false],
    ['a?.md', 'a.md', false],
    ['./src/*.js', 'src/a.js', true],
    ['a.b', 'axb', false],
    ['a+b(1).txt', 'a+b(1).txt', true],
    ['a+b(1).txt', 'aab1.txt', false],
    ['{a', '{a', true],
  ];
  for (const [glob, file, expected] of cases) {
    it(`${glob} ${expected ? 'matches' : 'does not match'} ${file}`, () => assert.equal(globToRegExp(glob).test(file), expected));
  }
});

describe('matchRules', () => {
  const match = (files) => names(matchRules(files, FAKE_RULES, SCRIPT_ROOT));

  it('returns nothing for an empty file list or an empty rule list', () => {
    assert.deepEqual(match([]), []);
    assert.deepEqual(names(matchRules(['a.py'], [], SCRIPT_ROOT)), []);
  });

  it('matches by extension in any directory', () => {
    assert.deepEqual(match(['a.py']), ['fake-python', 'fake-data']);
    assert.deepEqual(match(['deep/er/a.pyi']), ['fake-python']);
    assert.deepEqual(match(['a.pyc']), []);
  });

  it('matches a glob without a slash against the file name in any directory', () => {
    assert.deepEqual(match(['app.jsx']), ['fake-web']);
    assert.deepEqual(match(['src/deep/app.js']), ['fake-web']);
    assert.deepEqual(match(['app.jsx.map']), []);
    assert.deepEqual(match(['Makefile']), ['fake-makefile']);
    assert.deepEqual(match(['build/Makefile']), ['fake-makefile']);
    assert.deepEqual(match(['Makefile.bak']), []);
  });

  it('keeps a glob with a slash anchored to the repository root', () => {
    assert.deepEqual(match(['src/legacy/a/b.txt']), ['fake-legacy']);
    assert.deepEqual(match(['pkg/src/legacy/a.txt']), []);
    assert.deepEqual(match(['docs/a.md']), ['fake-docs']);
    assert.deepEqual(match(['docs/x/y/a.md']), ['fake-docs']);
    assert.deepEqual(match(['other/docs/a.md']), []);
    assert.deepEqual(match(['docs/a.txt']), []);
  });

  it('returns every rule that matches, in rule order, each once', () => {
    assert.deepEqual(match(['a.py', 'b.pyi', 'c.sql']), ['fake-python', 'fake-data']);
    assert.deepEqual(match(['x.sql', 'Makefile', 'src/legacy/y.py']), ['fake-python', 'fake-legacy', 'fake-makefile', 'fake-data']);
  });

  it('accepts ./ prefixes and absolute paths inside the repository', () => {
    assert.deepEqual(match(['./src/a.py']), ['fake-python', 'fake-data']);
    assert.deepEqual(match([path.join(SCRIPT_ROOT, 'src', 'a.py')]), ['fake-python', 'fake-data']);
  });

  it('resolves relative paths against the given cwd', () => {
    const cwd = path.join(SCRIPT_ROOT, 'src', 'legacy');
    assert.deepEqual(names(matchRules(['a.txt'], FAKE_RULES, cwd)), ['fake-legacy']);
    assert.deepEqual(names(matchRules(['a.py'], FAKE_RULES, cwd)), ['fake-python', 'fake-legacy', 'fake-data']);
  });

  it('ignores files outside the repository root', () => {
    assert.deepEqual(match(['../outside.py']), []);
    assert.deepEqual(match([path.resolve(SCRIPT_ROOT, '..', '..', 'elsewhere', 'a.py')]), []);
    assert.deepEqual(match(['../outside.py', 'inside.py']), ['fake-python', 'fake-data']);
  });

  it('applies a `contains` rule only to matching content, and to files that do not exist yet', () => {
    const rules = [...FAKE_RULES, { name: 'fake-aws', paths: ['**/*.py'], contains: '\\bboto3\\b', body: '## FakeAws' }];
    const aws = (content) => names(matchRules(['a.py'], rules, SCRIPT_ROOT, () => content)).includes('fake-aws');
    assert.ok(aws('import boto3\n'));
    assert.ok(!aws('import os\n'));
    assert.ok(aws(null), 'unknown content: the rule applies');
  });

  it('ignores the repository root itself', () => {
    assert.deepEqual(match(['.']), []);
  });
});

describe('render', () => {
  it('lists the files in the header and separates trimmed rule bodies with blank lines', () => {
    const rules = [{ body: '\n## One\n\n- a\n\n' }, { body: '## Two\n' }];
    assert.equal(render(rules, ['a.py', 'dir/b.sql']), 'Project rules for `a.py`, `dir/b.sql` (follow them in this change):\n\n## One\n\n- a\n\n## Two');
  });
});

describe('renderNames', () => {
  it('prints one line per file with the rule names, or none', () => {
    assert.equal(renderNames(FAKE_RULES, ['a.py', 'notes.txt', 'Makefile'], SCRIPT_ROOT), 'a.py: fake-python; fake-data\nnotes.txt: none\nMakefile: fake-makefile');
  });
});

describe('rules.mjs process', () => {
  let root;
  const run = (args, input, cwd = root) => spawnSync(process.execPath, [path.join(root, '.ai-bootstrap', 'rules.mjs'), ...args], { cwd, input, encoding: 'utf8' });

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-bootstrap-rules-'));
    fs.mkdirSync(path.join(root, '.ai-bootstrap'));
    fs.copyFileSync(SCRIPT, path.join(root, '.ai-bootstrap', 'rules.mjs'));
    fs.writeFileSync(path.join(root, '.ai-bootstrap', 'rules.json'), JSON.stringify(FAKE_RULES));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  describe('cli', () => {
    it('prints the usage and fails without arguments', () => {
      const result = run([]);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /usage: node \.ai-bootstrap\/rules\.mjs <file\.\.\.> \| --names <file\.\.\.> \| --list \| --check \| --hook/);
      assert.equal(result.stdout, '');
    });

    it('prints the usage and fails for an unknown option', () => {
      const result = run(['--bogus', 'a.py']);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /usage:/);
    });

    it('lists every rule with its paths and description', () => {
      const lines = run(['--list']).stdout.trim().split('\n');
      assert.equal(lines.length, FAKE_RULES.length);
      assert.equal(lines[0], 'fake-python: **/*.py, **/*.pyi — Fake Python rule');
      assert.equal(lines[4], 'fake-docs: docs/**/*.md', 'no separator when a rule has no description');
    });

    describe('--check', () => {
      const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });

      it('lists the rules that match no tracked or untracked file, and exits 0', () => {
        git('init', '-q');
        fs.mkdirSync(path.join(root, 'src'));
        fs.writeFileSync(path.join(root, 'src', 'a.py'), '');
        fs.writeFileSync(path.join(root, 'Makefile'), '');
        const result = run(['--check']);
        assert.equal(result.status, 0);
        assert.match(result.stdout, /^3 of 6 rules match at least one file/);
        assert.match(result.stdout, /No file in this repository matches:/);
        assert.match(result.stdout, /^ {2}fake-web: /m);
        assert.doesNotMatch(result.stdout, /^ {2}fake-python: /m);
        assert.doesNotMatch(result.stdout, /^ {2}fake-makefile: /m);
        assert.match(result.stdout, /^ {2}fake-docs: /m);
      });

      it('does not list anything when every rule matches', () => {
        git('init', '-q');
        for (const rel of ['a.py', 'app.js', 'src/legacy/x.txt', 'docs/a.md', 'Makefile', 'q.sql']) {
          fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
          fs.writeFileSync(path.join(root, rel), '');
        }
        const result = run(['--check']);
        assert.equal(result.status, 0);
        assert.doesNotMatch(result.stdout, /No file in this repository matches/);
      });

      it('fails with a message outside a git repository', () => {
        const result = run(['--check']);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /needs a git repository/);
      });
    });

    it('prints the matching rules under a header naming the files', () => {
      const result = run(['src/a.py', 'Makefile']);
      assert.equal(result.status, 0);
      assert.match(result.stdout, /^Project rules for `src\/a\.py`, `Makefile` \(follow them in this change\):/);
      for (const heading of ['FakePython', 'FakeMakefile', 'FakeData']) assert.match(result.stdout, new RegExp(`## ${heading}`));
      assert.doesNotMatch(result.stdout, /## FakeWeb|## FakeLegacy|## FakeDocs/);
    });

    it('--names prints only the rule names per file, without rule texts', () => {
      const result = run(['--names', 'src/a.py', 'notes.txt']);
      assert.equal(result.status, 0);
      assert.equal(result.stdout, 'src/a.py: fake-python; fake-data\nnotes.txt: none\n');
    });

    it('--names without files prints the usage and fails', () => {
      const result = run(['--names']);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /usage:/);
    });

    it('says so when no rule applies', () => {
      const result = run(['notes.txt']);
      assert.equal(result.status, 0);
      assert.equal(result.stdout.trim(), 'No file-specific rules apply to these files.');
    });

    it('treats files outside the repository as having no rules', () => {
      assert.match(run(['../outside.py']).stdout, /No file-specific rules apply/);
    });

    it('accepts absolute paths inside the repository', () => {
      assert.match(run([path.join(root, 'src', 'a.py')]).stdout, /## FakePython/);
    });

    it('fails with a message when the rule index is missing', () => {
      fs.rmSync(path.join(root, '.ai-bootstrap', 'rules.json'));
      const result = run(['a.py']);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /rules\.json/);
    });
  });

  describe('--hook', () => {
    let sessions;
    const seenFile = (id) => path.join(os.tmpdir(), `ai-bootstrap-rules-${id.replace(/[^\w-]/g, '_')}.json`);
    const newSession = () => {
      const id = `test-${process.pid}-${Date.now()}-${sessions.length}`;
      sessions.push(id);
      return id;
    };
    const event = (session, toolInput, extra = {}) => JSON.stringify({ session_id: session, cwd: root, tool_name: 'Edit', tool_input: toolInput, ...extra });
    const context = (result) => (result.stdout ? JSON.parse(result.stdout).hookSpecificOutput.additionalContext : '');

    beforeEach(() => {
      sessions = [];
    });
    afterEach(() => sessions.forEach((id) => fs.rmSync(seenFile(id), { force: true })));

    it('adds the matching rules as PreToolUse context', () => {
      const result = run(['--hook'], event(newSession(), { file_path: path.join(root, 'src', 'a.py') }));
      assert.equal(result.status, 0);
      const output = JSON.parse(result.stdout).hookSpecificOutput;
      assert.equal(output.hookEventName, 'PreToolUse');
      assert.match(output.additionalContext, /^Project rules for `src\/a\.py` /);
      assert.match(output.additionalContext, /## FakePython[\s\S]*## FakeData/);
    });

    it('passes each rule once per session and only the new ones afterwards', () => {
      const session = newSession();
      const first = context(run(['--hook'], event(session, { file_path: 'a.pyi' })));
      assert.match(first, /## FakePython/);
      assert.doesNotMatch(first, /## FakeData/);
      assert.equal(run(['--hook'], event(session, { file_path: 'a.pyi' })).stdout, '');
      assert.equal(run(['--hook'], event(session, { file_path: 'other/b.pyi' })).stdout, '', 'a different file of the same kind');

      const next = context(run(['--hook'], event(session, { file_path: 'c.py' })));
      assert.match(next, /## FakeData/, 'FakeData is new in this session');
      assert.doesNotMatch(next, /## FakePython/, 'FakePython was already passed');
    });

    it('keeps sessions independent', () => {
      assert.match(context(run(['--hook'], event(newSession(), { file_path: 'a.py' }))), /## FakePython/);
      assert.match(context(run(['--hook'], event(newSession(), { file_path: 'a.py' }))), /## FakePython/);
    });

    describe('with rules too long for a hook', () => {
      const BIG = [
        { name: 'big', paths: ['**/*.py'], body: `## Big\n\n${'- a long rule line\n'.repeat(600)}` },
        { name: 'aws', paths: ['**/*.py'], contains: '\\bboto3\\b', body: '## Aws\n\n- aws rule' },
      ];
      const shell = (session, command, extra = {}) => run(['--hook'], JSON.stringify({ session_id: session, cwd: root, tool_name: 'Bash', tool_input: { command }, ...extra }));
      const decision = (result) => (result.stdout ? JSON.parse(result.stdout).hookSpecificOutput : null);

      beforeEach(() => fs.writeFileSync(path.join(root, '.ai-bootstrap', 'rules.json'), JSON.stringify(BIG)));

      it('denies the first edit and names the command that prints them', () => {
        const session = newSession();
        const out = decision(run(['--hook'], event(session, { file_path: path.join(root, 'src', 'a.py') })));
        assert.equal(out.permissionDecision, 'deny');
        assert.match(out.permissionDecisionReason, /Project rules apply to `src\/a\.py`: big, aws\./);
        assert.match(out.permissionDecisionReason, /^node ".+\/\.ai-bootstrap\/rules\.mjs" ".+\/src\/a\.py"$/m);
        assert.equal(out.permissionDecision, decision(run(['--hook'], event(session, { file_path: 'src/a.py' }))).permissionDecision, 'still denied');
      });

      it('lets the edit through once the agent has run rules.mjs for the file', () => {
        const session = newSession();
        assert.equal(shell(session, 'node .ai-bootstrap/rules.mjs --names src/a.py').stdout, '');
        assert.equal(decision(run(['--hook'], event(session, { file_path: 'src/a.py' }))).permissionDecision, 'deny', '--names prints no rule texts');
        assert.equal(shell(session, `cd "${root}" && node "$(git rev-parse --show-cdup).ai-bootstrap/rules.mjs" src/a.py 2>&1 | head -400`).stdout, '');
        assert.equal(run(['--hook'], event(session, { file_path: 'src/b.py' })).stdout, '');
        assert.equal(decision(run(['--hook'], event(session, { file_path: 'src/a.py' }, { agent_id: 'sub-1' }))).permissionDecision, 'deny', 'a subagent reads them itself');
      });

      it('judges `contains` by the content the edit writes', () => {
        fs.writeFileSync(path.join(root, '.ai-bootstrap', 'rules.json'), JSON.stringify(BIG.slice(1)));
        const session = newSession();
        assert.equal(run(['--hook'], event(session, { file_path: 'src/a.py', content: 'import os\n' }, { tool_name: 'Write' })).stdout, '');
        assert.match(context(run(['--hook'], event(session, { file_path: 'src/a.py', content: 'import boto3\n' }, { tool_name: 'Write' }))), /## Aws/);
      });
    });

    it('reads every file of a MultiEdit call', () => {
      const result = run(['--hook'], event(newSession(), { file_path: 'a.py', edits: [{ file_path: 'src/legacy/b.txt' }, { file_path: 'Makefile' }] }));
      const text = context(result);
      for (const heading of ['FakePython', 'FakeLegacy', 'FakeMakefile']) assert.match(text, new RegExp(`## ${heading}`));
      assert.match(text, /`a\.py`, `src\/legacy\/b\.txt`, `Makefile`/);
    });

    it('reads the notebook path of a NotebookEdit call', () => {
      assert.match(context(run(['--hook'], event(newSession(), { notebook_path: 'nb.py' }))), /## FakePython/);
    });

    it('resolves relative paths against the cwd from the event, then the process cwd', () => {
      const sub = path.join(root, 'src', 'legacy');
      fs.mkdirSync(sub, { recursive: true });
      assert.match(context(run(['--hook'], event(newSession(), { file_path: 'x.txt' }, { cwd: sub }), sub)), /## FakeLegacy/);
      assert.match(context(run(['--hook'], JSON.stringify({ session_id: newSession(), tool_input: { file_path: 'src/legacy/x.txt' } }))), /## FakeLegacy/);
    });

    it('stays silent and writes no session state when nothing matches', () => {
      const session = newSession();
      for (const toolInput of [{ file_path: 'notes.txt' }, {}, { file_path: '../outside.py' }]) {
        const result = run(['--hook'], event(session, toolInput));
        assert.equal(result.status, 0);
        assert.equal(result.stdout, '');
      }
      assert.ok(!fs.existsSync(seenFile(session)));
    });

    it('stays silent when the event has no tool input', () => {
      const result = run(['--hook'], JSON.stringify({ session_id: newSession(), cwd: root }));
      assert.equal(result.status, 0);
      assert.equal(result.stdout, '');
    });

    it('records the rules it passed in a session file named from a sanitized session id', () => {
      const session = `${newSession()}/with weird:chars`;
      sessions.push(session);
      run(['--hook'], event(session, { file_path: 'a.py' }));
      assert.deepEqual(JSON.parse(fs.readFileSync(seenFile(session), 'utf8')).sort(), ['fake-data', 'fake-python']);
    });

    it('starts over when the session file is corrupt', () => {
      const session = newSession();
      fs.writeFileSync(seenFile(session), '{not json');
      assert.match(context(run(['--hook'], event(session, { file_path: 'a.py' }))), /## FakePython/);
      assert.deepEqual(JSON.parse(fs.readFileSync(seenFile(session), 'utf8')).sort(), ['fake-data', 'fake-python']);
    });

    it('never blocks the edit: bad input exits 0 and reports on stderr', () => {
      for (const input of ['not json', '']) {
        const result = run(['--hook'], input);
        assert.equal(result.status, 0);
        assert.match(result.stderr, /ai-bootstrap rules hook/);
        assert.equal(result.stdout, '');
      }
    });

    it('never blocks the edit when the rule index is missing', () => {
      fs.rmSync(path.join(root, '.ai-bootstrap', 'rules.json'));
      const result = run(['--hook'], event(newSession(), { file_path: 'a.py' }));
      assert.equal(result.status, 0);
      assert.match(result.stderr, /ai-bootstrap rules hook/);
    });
  });
});

describe('bundled language rules', () => {
  let cwd;
  it('loads conditional Lambda testing advice from the Claude index only for matching files', () => {
    install({ cwd, profiles: ['sdlc'], targets: ['claude'] });
    const file = path.join(cwd, 'test_handler.py');
    const lookup = () => spawnSync(process.execPath, ['.ai-bootstrap/rules.mjs', 'test_handler.py'], { cwd, encoding: 'utf8' }).stdout;
    assert.equal(fs.existsSync(path.join(cwd, '.claude/rules/python-lambda-testing.md')), false);
    fs.writeFileSync(file, 'def test_basic(): pass');
    assert.doesNotMatch(lookup(), /collecting handler/);
    fs.writeFileSync(file, 'from handler import lambda_handler');
    assert.match(lookup(), /propagate=False.*collecting handler/);
  });
  const headings = (files) => {
    const out = spawnSync(process.execPath, [path.join(cwd, '.ai-bootstrap', 'rules.mjs'), ...files], { cwd, encoding: 'utf8' }).stdout;
    return [...out.matchAll(/^## (\w+)$/gm)].map((m) => m[1]);
  };

  beforeEach(() => {
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-bootstrap-bundled-'));
    install({ cwd, profiles: ['sdlc'], targets: ['agents-md'] });
  });
  afterEach(() => fs.rmSync(cwd, { recursive: true, force: true }));

  const cases = [
    ['my_code.py', ['Python']],
    ['pkg/types.pyi', ['Python']],
    ['pkg/mod.pyc', []],
    ['a.js', ['JavaScript']],
    ['lib/a.mjs', ['JavaScript']],
    ['lib/a.cjs', ['JavaScript']],
    ['ui/a.jsx', ['JavaScript']],
    ['a.json', []],
    ['src/a.ts', ['TypeScript']],
    ['src/a.mts', ['TypeScript']],
    ['README.md', []],
  ];
  for (const [file, expected] of cases) {
    it(`${file} -> ${expected.length ? expected.join(', ') : 'no rules'}`, () => assert.deepEqual(headings([file]), expected));
  }

  it('combines the rules of mixed files in one call', () => {
    assert.deepEqual(headings(['a.py', 'b.ts', 'c.md']).sort(), ['Python', 'TypeScript']);
  });

  it('distinguishes SQS consumers from producers and flags ambiguous event evidence', () => {
    const rules = JSON.parse(fs.readFileSync(path.join(cwd, '.ai-bootstrap', 'rules.json'), 'utf8'));
    const decide = (text) => {
      const { matched, reviews } = resolveRules(['worker.py'], rules, SCRIPT_ROOT, () => text);
      return { required: names(matched).includes('python-lambda-sqs'), reviews };
    };
    assert.deepEqual(decide('boto3.client("sqs").send_message(MessageBody=data)'), { required: false, reviews: [] });
    assert.equal(decide("def parse(data):\n    return data.get('Records')[0].get('body')").required, true);
    assert.equal(decide('async def consume(msg: SQSEvent, ctx):\n    await run(msg.records)').required, true);
    assert.equal(decide(null).required, true, 'unknown content still gets all candidate rules');

    const fixture = decide('sample = {"Records": []}');
    assert.equal(fixture.required, false);
    assert.match(fixture.reviews.join('\n'), /worker\.py.*python-lambda-sqs.*advisory.*Records/);
    const delegated = decide('def handler(event, context):\n    consume(event["Records"])');
    assert.equal(delegated.required, true);
    assert.match(delegated.reviews.join('\n'), /required.*Records.*event source/);
  });
});

describe('bundled frontend rules', () => {
  let rules;

  beforeEach(() => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-bootstrap-frontend-'));
    try {
      install({ cwd, profiles: ['sdlc'], targets: ['agents-md'] });
      rules = JSON.parse(fs.readFileSync(path.join(cwd, '.ai-bootstrap', 'rules.json'), 'utf8'));
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });

  const matched = (file) => names(matchRules([file], rules, SCRIPT_ROOT));

  it('a frontend script gets the JavaScript, async UI and DOM rules', () => {
    assert.deepEqual(matched('frontend/src/uploadView.js').sort(), ['frontend-dom', 'javascript', 'javascript-async-ui']);
  });

  it('a frontend stylesheet gets the DOM and CSS rules', () => {
    assert.deepEqual(matched('frontend/src/styles.css').sort(), ['css', 'frontend-dom']);
  });

  it('a frontend page gets only the DOM rule', () => {
    assert.deepEqual(matched('frontend/index.html'), ['frontend-dom']);
  });

  it('a stylesheet outside frontend gets only the CSS rule', () => {
    assert.deepEqual(matched('docs/site.css'), ['css']);
  });

  it('a Python backend file gets none of the frontend rules', () => {
    const got = matched('backend/paint/handler.py');
    for (const name of ['css', 'frontend-dom', 'javascript', 'javascript-async-ui']) assert.ok(!got.includes(name), name);
  });

  it('a backend script outside frontend gets no DOM rule', () => {
    assert.ok(!matched('backend/tools/build.js').includes('frontend-dom'));
  });
});

describe('bundled miniature_guide rules', () => {
  const BACKEND_RULES = ['aws', 'code-review', 'error-handling', 'logging', 'naming', 'repository-conventions', 'sqs-lambda'];
  let rules;

  beforeEach(() => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-bootstrap-guide-'));
    try {
      install({ cwd, profiles: ['miniature_guide'], targets: ['agents-md'] });
      rules = JSON.parse(fs.readFileSync(path.join(cwd, '.ai-bootstrap', 'rules.json'), 'utf8'));
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });

  for (const file of ['backend/paint/handler.py', 'miniature-ai-guide/backend/paint/handler.py']) {
    it(`${file} gets backend documentation, project and sdlc Python rules`, () => {
      const matched = names(matchRules([file], rules, SCRIPT_ROOT));
      for (const name of [...BACKEND_RULES, 'guide-module-docs', 'python']) assert.ok(matched.includes(name), `${name} should match ${file}`);
    });
  }

  it('scopes frontend, module documentation and delivery rules to their project paths', () => {
    for (const [file, expected] of [
      ['frontend/src/api.js', ['guide-frontend']],
      ['app/frontend/src/views/login.js', ['guide-frontend']],
      ['frontend/src/a.py', []],
      ['backend/paint/README.md', []],
      ['frontend/README.md', []],
      ['backend/paint/requirements.txt', ['guide-delivery']],
      ['infra/constructs/python_lambda.py', ['guide-delivery']],
      ['.github/workflows/deploy.yml', ['guide-delivery']],
      ['docs/example.yaml', []],
    ]) {
      const matched = names(matchRules([file], rules, SCRIPT_ROOT));
      assert.deepEqual(matched.filter((name) => name.startsWith('guide-')), expected, file);
      if (!file.startsWith('backend/')) assert.ok(!matched.some((name) => BACKEND_RULES.includes(name)), file);
    }
  });

  it('keeps module contracts in code and tests without requiring module READMEs', () => {
    const byName = new Map(rules.map((rule) => [rule.name, rule.body]));
    for (const name of ['guide-module-docs', 'guide-frontend', 'repository-conventions', 'sqs-lambda', 'python-lambda-sqs']) {
      assert.ok(byName.get(name), name);
      assert.doesNotMatch(byName.get(name), /(?:module|frontend\/|in the)\s*[`]*README/i, name);
    }
    assert.match(byName.get('guide-module-docs'), /docstrings.*tests/i);
    assert.match(byName.get('guide-delivery'), /infra\/README\.md/);
  });
});
