import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { install } from '../src/installer.js';
import { parseMap } from '../profiles/sdlc/skills/sdlc-discovery/repomap.mjs';

// The code map (.sdlc/_repo/map.md): the status of its areas, the stamps, what the explorer is told at start,
// what it must leave at stop and who may write which file, as installed for Claude Code.
let root;
let hook;

const git = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root, encoding: 'utf8' });
const write = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const repomap = (...args) => spawnSync(process.execPath, ['.claude/skills/sdlc-discovery/repomap.mjs', ...args], { cwd: root, encoding: 'utf8' });
const status = () => repomap('status').stdout;
const event = (name, input) => hook.run(name, { cwd: root, hook_event_name: name, ...input }, { CLAUDE_PROJECT_DIR: root });
const start = () => event('SubagentStart', { agent_type: 'sdlc-explorer', agent_id: 'e1' });
const stop = (id = 'e1') => event('SubagentStop', { agent_type: 'sdlc-explorer', agent_id: id });
const writeTool = (rel, agent_type) => event('PreToolUse', { tool_name: 'Write', tool_input: { file_path: path.join(root, rel), content: 'x' }, ...(agent_type ? { agent_type } : {}) });

const MAP = '# Code map\n\n### api\n- paths: `src/api/**`\nEntry: handlers in `src/api/handler.py`; tests in `tests/api`.\n\n### billing\n- paths: `src/billing/**`, `tests/billing/**`\nEntry: invoices in `src/billing/invoice.py`.\n';
const codeDoc = (places) => `---\nticket: 42\nstatus: done\n---\n\n${[
  ['How the project works', 'Python.\nTest suites: none, the project has no tests.'],
  ['Baseline state', '`git status --short`: clean'],
  ['External configuration', 'Not checked.'],
  ['Places to change', places],
  ['Docs and conventions', 'None found.'],
  ['Related code', '- none'],
  ['Tests', 'none'],
  ['Risks and questions', 'none'],
  ['Side findings', 'none'],
].map(([title, body]) => `## ${title}\n${body}\n`).join('\n')}`;

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-repomap-'));
  git('init', '-q', '-b', 'main');
  write('.gitignore', '.sdlc/\n');
  install({ cwd: root, profiles: ['sdlc'], targets: ['claude'] });
  write('src/api/handler.py', 'def handle():\n    pass\n');
  write('src/api/routes.py', 'ROUTES = []\n');
  write('src/billing/invoice.py', 'def invoice():\n    pass\n');
  write('tests/billing/test_invoice.py', 'def test_invoice():\n    pass\n');
  write('docs/guide.md', '# Guide\n');
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  git('switch', '-q', '-c', 'feat/42-export');
  write('.sdlc/42/discovery/issue.md', '---\nticket: 42\nstatus: done\n---\n');
  hook = await import(pathToFileURL(path.join(root, '.ai-bootstrap/hooks/sdlc-hook.mjs')).href);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('parseMap', () => {
  it('reads areas and reports the ones the hooks cannot use', () => {
    const { areas, problems } = parseMap([
      '# Code map', '### api', '- paths: `src/api/**`, `tests/api/**`', 'Handlers.',
      '### Bad Name', '- paths: `x/**`', 'Entry.',
      '### no-paths', 'Entry.',
      '### empty', '- paths: `e/**`',
      '### api', '- paths: `src/other/**`', 'Entry.',
    ].join('\n'));
    assert.deepEqual(areas.map((a) => [a.name, a.paths]), [['api', ['src/api/**', 'tests/api/**']]]);
    assert.equal(problems.length, 4);
    assert.match(problems.join('\n'), /"Bad Name": the name is lowercase/);
    assert.match(problems.join('\n'), /"no-paths" has no `- paths/);
    assert.match(problems.join('\n'), /"empty" has no entry/);
    assert.match(problems.join('\n'), /"api" is listed twice/);
  });
});

describe('status and stamp', () => {
  it('says there is no map before the first ticket wrote one', () => {
    assert.match(status(), /No code map yet/);
  });

  it('calls an area not verified until it is stamped, then valid', () => {
    write('.sdlc/_repo/map.md', MAP);
    assert.match(status(), /^- not verified yet: api, billing$/m);
    const result = repomap('stamp', 'api');
    assert.equal(result.status, 0, result.stderr);
    assert.match(status(), /^- valid .*: api$/m);
    assert.match(status(), /^- not verified yet: billing$/m);
  });

  it('turns an area stale when a file of it changes or appears, and names the files', () => {
    write('.sdlc/_repo/map.md', MAP);
    repomap('stamp', 'api', 'billing');
    write('src/api/handler.py', 'def handle():\n    return 1\n');
    write('src/api/new.py', 'x = 1\n');
    const out = status();
    assert.match(out, /^- stale: api \(changed: src\/api\/handler\.py, src\/api\/new\.py\)$/m);
    assert.match(out, /^- valid .*: billing$/m);
    repomap('stamp', 'api');
    assert.doesNotMatch(status(), /stale/);
  });

  it('ignores a line-ending change and files under .sdlc/', () => {
    write('.sdlc/_repo/map.md', MAP);
    repomap('stamp', 'api');
    write('src/api/routes.py', 'ROUTES = []\r\n');
    write('.sdlc/42/notes.md', 'x');
    assert.doesNotMatch(status(), /stale/);
  });

  it('lists the folders no area covers', () => {
    write('.sdlc/_repo/map.md', MAP);
    repomap('stamp', 'api', 'billing');
    const out = status();
    assert.match(out, /^- \d+ files are in no area: .*docs\/ \(1\)/m);
    assert.doesNotMatch(out, /\.claude|\.ai-bootstrap|src\/|tests\//);
  });

  it('refuses to stamp an area the map lacks or one that matches no file, and forgets removed areas', () => {
    write('.sdlc/_repo/map.md', `${MAP}\n### ghost\n- paths: \`nowhere/**\`\nEntry.\n`);
    assert.match(repomap('stamp', 'nope').stderr, /no valid area "nope"/);
    assert.match(repomap('stamp', 'ghost').stderr, /area "ghost": its paths match no file/);
    repomap('stamp', 'api', 'billing');
    write('.sdlc/_repo/map.md', MAP.replace(/### billing[\s\S]*/, ''));
    repomap('stamp', 'api');
    assert.deepEqual(Object.keys(JSON.parse(read('.sdlc/_repo/stamps.json'))), ['api']);
  });

  it('warns when an area is stamped with uncommitted changes', () => {
    write('.sdlc/_repo/map.md', MAP);
    write('src/api/handler.py', 'def handle():\n    return 2\n');
    assert.match(repomap('stamp', 'api').stderr, /stamped with uncommitted changes in src\/api\/handler\.py/);
  });
});

describe('explorer at start', () => {
  it('is told to create the map when there is none', async () => {
    const context = (await start()).hookSpecificOutput.additionalContext;
    assert.match(context, /Code map \(\.sdlc\/_repo\/map\.md\)/);
    assert.match(context, /No code map yet/);
  });

  it('gets the state of every area', async () => {
    write('.sdlc/_repo/map.md', MAP);
    repomap('stamp', 'api', 'billing');
    write('src/billing/invoice.py', 'def invoice():\n    return 0\n');
    const context = (await start()).hookSpecificOutput.additionalContext;
    assert.match(context, /^- valid .*: api$/m);
    assert.match(context, /^- stale: billing \(changed: src\/billing\/invoice\.py\)$/m);
    assert.match(context, /do not re-read its code/);
  });
});

describe('explorer at stop', () => {
  const reason = async (id) => (await stop(id))?.reason ?? null;

  it('needs a map when a place to change exists, and none for a new file only', async () => {
    write('.sdlc/42/discovery/code.md', codeDoc('- `src/api/new_module.py` - new file'));
    await start();
    assert.equal(await stop(), null);
    write('.sdlc/42/discovery/code.md', codeDoc('- `src/api/handler.py:1` - handle()'));
    assert.match(await reason('e2'), /\.sdlc\/_repo\/map\.md does not exist/);
  });

  it('sends the explorer back for a place outside every area, and for an area that is not verified', async () => {
    write('.sdlc/_repo/map.md', MAP);
    write('.sdlc/42/discovery/code.md', codeDoc('- `src/api/handler.py:1` - handle()\n- `docs/guide.md:1` - the guide'));
    await start();
    const first = await reason();
    assert.match(first, /1 places to change are in no area of map\.md \(docs\/guide\.md\)/);
    assert.match(first, /api \(not verified\): .*repomap\.mjs stamp api/);
  });

  it('reports a stale area and lets the explorer through once it is stamped', async () => {
    write('.sdlc/_repo/map.md', MAP);
    repomap('stamp', 'api');
    write('src/api/routes.py', 'ROUTES = [1]\n');
    write('.sdlc/42/discovery/code.md', codeDoc('- `src/api/handler.py:1` - handle()'));
    await start();
    assert.match(await reason(), /api \(stale\)/);
    repomap('stamp', 'api');
    assert.equal(await stop('e2'), null);
  });

  it('does not ask for a stamp on an area the places do not touch', async () => {
    write('.sdlc/_repo/map.md', MAP);
    repomap('stamp', 'api');
    write('src/billing/invoice.py', 'def invoice():\n    return 3\n');
    write('.sdlc/42/discovery/code.md', codeDoc('- `src/api/handler.py:1` - handle()'));
    await start();
    assert.equal(await stop(), null);
  });

  it('reports a malformed area', async () => {
    write('.sdlc/_repo/map.md', `${MAP}\n### Odd Name\n- paths: \`x/**\`\nEntry.\n`);
    repomap('stamp', 'api');
    write('.sdlc/42/discovery/code.md', codeDoc('- `src/api/handler.py:1` - handle()'));
    await start();
    assert.match(await reason(), /map\.md: area "Odd Name": the name is lowercase/);
  });
});

describe('who writes the map', () => {
  it('lets only the explorer write map.md and nobody write stamps.json', async () => {
    assert.equal(await writeTool('.sdlc/_repo/map.md', 'sdlc-explorer'), null);
    const main = await writeTool('.sdlc/_repo/map.md');
    assert.match(main.hookSpecificOutput.permissionDecisionReason, /written only by sdlc-explorer/);
    assert.match((await writeTool('.sdlc/_repo/map.md', 'sdlc-implementer')).hookSpecificOutput.permissionDecisionReason, /written only by sdlc-explorer/);
    for (const agent of ['sdlc-explorer', undefined]) {
      assert.match((await writeTool('.sdlc/_repo/stamps.json', agent)).hookSpecificOutput.permissionDecisionReason, /written only by repomap\.mjs/);
    }
  });
});
