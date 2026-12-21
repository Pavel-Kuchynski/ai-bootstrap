import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { parseFrontmatter } from '../src/frontmatter.js';
import { listProfiles, loadManifest, walk } from '../src/catalog.js';
import { ConflictError, LOCK_FILE, drift, install, plan, readLock, sync, uninstall } from '../src/installer.js';
import { globToRegExp } from '../profiles/sdlc/agents/scripts/rules.mjs';
import { TARGET_NAMES } from '../src/targets.js';

let cwd;
const read = (rel) => fs.readFileSync(path.join(cwd, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(cwd, rel));

beforeEach(() => {
  cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-bootstrap-'));
});
afterEach(() => fs.rmSync(cwd, { recursive: true, force: true }));

function assertSkillLauncher(body, entry, agent) {
  assert.equal(body.trim(), `Read and follow \`${entry}\` in the installed assistant settings directory (\`.claude/\` or \`.github/\`).`, agent);
}

describe('install', () => {
  const developerSkills = [
    'commit-message', 'debug', 'github-actions', 'javascript-frontend-engineering',
    'pull-request', 'python-workflow', 'review-docs', 'test-execution', 'write-tests',
  ];

  it('registers every developer skill directory and ships no developer agents or loose copies', () => {
    const manifest = loadManifest('developer');
    assert.deepEqual(manifest.agents, []);
    assert.deepEqual(manifest.skills.slice().sort(), developerSkills.map((name) => `skills/${name}`));
    assert.deepEqual(fs.readdirSync(path.join(manifest.dir, 'skills')).sort(), developerSkills);
    assert.ok(!walk(manifest.dir).some((file) => file.startsWith('agents/')));
  });

  it('keeps developer and architect independent and rejects fresh base installs', () => {
    assert.ok(!listProfiles().includes('base'));
    assert.throws(() => install({ cwd, profiles: ['base'], targets: ['claude'] }), /unknown profile "base"/);
    const { manifests, outputs } = plan({ profiles: ['developer', 'architect'], targets: ['agents-md'] });
    assert.deepEqual(manifests.map((m) => m.name), ['developer', 'architect']);
    assert.deepEqual(outputs, []);
  });

  it('adds wiki guidance only for miniature_guide and retains the inherited skills on uninstall', () => {
    install({ cwd, profiles: ['sdlc'], targets: ['claude', 'copilot', 'codex'] });
    const roots = ['.claude', '.github', '.agents'];
    const wiki = roots.map((root) => `${root}/skills/guide-wiki/SKILL.md`);
    assert.ok(!wiki.some(exists));
    install({ cwd, profiles: ['miniature_guide'] });
    assert.ok(wiki.every(exists));
    assert.deepEqual(sync({ cwd }).changes, []);
    uninstall({ cwd, profiles: ['miniature_guide'] });
    assert.ok(!wiki.some(exists));
    for (const root of roots) {
      for (const skill of [...developerSkills, 'sdlc']) assert.ok(exists(`${root}/skills/${skill}/SKILL.md`));
    }
  });

  it('upgrades a managed test-writer on both targets and protects local changes', () => {
    const profilesDir = path.join(cwd, 'legacy');
    const legacy = path.join(profilesDir, 'developer');
    fs.mkdirSync(path.join(legacy, 'agents'), { recursive: true });
    fs.writeFileSync(path.join(legacy, 'manifest.json'), JSON.stringify({
      name: 'developer', description: 'Previous developer', agents: ['agents/test-writer.md'],
    }));
    fs.writeFileSync(path.join(legacy, 'agents/test-writer.md'), '---\nname: test-writer\ndescription: Writes tests\n---\nWrite tests.');
    install({ cwd, profilesDir, profiles: ['developer'], targets: ['claude', 'copilot'] });
    const old = ['.claude/agents/test-writer.md', '.github/agents/test-writer.agent.md'];
    const userFile = '.github/agents/custom.agent.md';
    fs.writeFileSync(path.join(cwd, userFile), 'mine');
    for (const file of old) {
      const original = read(file);
      fs.appendFileSync(path.join(cwd, file), 'local');
      assert.throws(() => sync({ cwd }), ConflictError);
      assert.equal(read(file), original + 'local');
      assert.ok(old.every(exists));
      fs.writeFileSync(path.join(cwd, file), original);
    }
    sync({ cwd });
    assert.ok(!old.some(exists));
    for (const root of ['.claude', '.github']) assert.ok(exists(`${root}/skills/write-tests/SKILL.md`));
    assert.deepEqual(sync({ cwd }).changes, []);
    uninstall({ cwd, profiles: ['developer'] });
    assert.equal(read(userFile), 'mine');
  });

  for (const [target, root] of [
    ['claude', '.claude'],
    ['copilot', '.github'],
    ['codex', '.agents'],
  ]) {
    it(`installs only self-contained developer skills for ${target}`, () => {
      install({ cwd, profiles: ['developer'], targets: [target] });
      assert.deepEqual(fs.readdirSync(path.join(cwd, root)), ['skills']);
      assert.deepEqual(fs.readdirSync(path.join(cwd, root, 'skills')).sort(), developerSkills);
      for (const name of developerSkills) {
        const dir = `${root}/skills/${name}`;
        assert.equal(parseFrontmatter(read(`${dir}/SKILL.md`)).data.name, name);
        for (const file of walk(path.join(cwd, dir))) {
          const content = read(`${dir}/${file}`);
          assert.doesNotMatch(content, /test-writer|python-developer|python-code-reviewer|docs-reviewer-fixer|javascript-developer|\bdevops\b|aws-architect|subagent_type|miniature-ai-guide|schema-parsing|[A-Z]:\\/i, name);
          for (const [, link] of content.matchAll(/\]\(([^)#]+\.md)(?:#[^)]+)?\)/g)) {
            assert.ok(exists(path.join(dir, path.dirname(file), link)), `${name} missing ${link}`);
          }
        }
      }
    });
  }

  for (const [target, root, suffix] of [
    ['claude', '.claude', '.md'],
    ['copilot', '.github', '.agent.md'],
  ]) {
    it(`keeps each architect agent a launcher for its installed stage skill on ${target}`, () => {
      install({ cwd, profiles: ['architect'], targets: [target] });
      assert.deepEqual(fs.readdirSync(path.join(cwd, root)).sort(), ['agents', 'skills']);

      const entry = `${root}/skills/architect/SKILL.md`;
      const rows = [...read(entry).matchAll(/\| `(architect-[\w-]+)` \| \[(architect-[\w-]+)\]\(([^)]+)\)/g)];
      assert.deepEqual(fs.readdirSync(path.join(cwd, root, 'agents')).sort(), rows.map(([, agent]) => agent + suffix).sort());
      assert.deepEqual(rows.map(([, agent, skill]) => [agent, skill]), [
        ['architect-analyst', 'architect-intake'],
        ['architect-explorer', 'architect-discovery'],
        ['architect-facilitator', 'architect-clarify'],
        ['architect-planner', 'architect-plan'],
        ['architect-drafter', 'architect-issues'],
        ['architect-publisher', 'architect-publish'],
      ]);
      for (const [, agent, skill, link] of rows) {
        const definition = parseFrontmatter(read(`${root}/agents/${agent}${suffix}`));
        assert.equal(definition.data.name, agent);
        const stage = `skills/${skill}/SKILL.md`;
        assertSkillLauncher(definition.body, stage, agent);
        const installed = path.join(path.dirname(entry), link);
        assert.equal(installed, path.join(root, stage));
        const { data, body } = parseFrontmatter(read(installed));
        assert.equal(data.name, skill);
        if (skill === 'architect-plan') {
          assert.match(body, /limit file edits to the plan/i);
        } else if (skill === 'architect-publish') {
          assert.match(body, /before any write[\s\S]*original user instructions/i);
        } else {
          assert.match(body, /read-only/i, skill);
        }
      }
    });
  }

  it('installs Codex project agents that point to their own skills and omit Claude settings', () => {
    const profiles = ['architect', 'sdlc'];
    const cli = spawnSync(process.execPath, [path.resolve('bin/ai-bootstrap.js'), 'install', ...profiles, '--target', 'codex'], { cwd, encoding: 'utf8' });
    assert.equal(cli.status, 0, cli.stderr);
    assert.deepEqual(readLock(cwd).targets, ['codex']);
    assert.deepEqual(fs.readdirSync(path.join(cwd, '.codex')), ['agents']);
    assert.ok(!exists('.github') && !exists('.claude') && !exists('.ai-bootstrap/hooks'));
    for (const profile of profiles) {
      const manifest = loadManifest(profile);
      for (const rel of manifest.agents) {
        const { data, body } = parseFrontmatter(fs.readFileSync(path.join(manifest.dir, rel), 'utf8'));
        const entry = '.agents/' + body.match(/`(skills\/[^`]+)`/)[1];
        assert.ok(exists(entry), entry);
        assert.equal(read(`.codex/agents/${data.name}.toml`), [
          `name = "${data.name}"`,
          `description = ${JSON.stringify(data.description)}`,
          `developer_instructions = "Read and follow \`${entry}\`."`,
          '',
        ].join('\n'));
      }
    }
    assert.match(read('AGENTS.md'), /## File-specific rules/);
    assert.equal(sync({ cwd }).changes.length, 0);
    const agent = '.codex/agents/sdlc-stage.toml';
    fs.appendFileSync(path.join(cwd, agent), '# local changes\n');
    assert.deepEqual(drift(cwd), [{ path: agent, state: 'modified' }]);
    assert.throws(() => sync({ cwd }), ConflictError);
  });

  it('escapes quotes, backslashes and newlines in standalone Codex agent instructions', () => {
    const dir = path.join(cwd, 'sample');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
      name: 'sample', description: 'Sample', agents: ['helper.md'],
    }));
    fs.writeFileSync(path.join(dir, 'helper.md'), '---\ndescription: Check "paths"\n---\nRead C:\\docs.\nReport "issues".\n');
    install({ cwd, profilesDir: cwd, profiles: ['sample'], targets: ['codex'] });
    assert.equal(read('.codex/agents/helper.toml'), String.raw`name = "helper"
description = "Check \"paths\""
developer_instructions = "Read C:\\docs.\nReport \"issues\"."
`);
  });

  it('shares rules between codex and agents-md and leaves unrelated files on removal', () => {
    const notes = '# Local instructions\n';
    fs.writeFileSync(path.join(cwd, 'AGENTS.md'), notes);
    fs.mkdirSync(path.join(cwd, '.codex'));
    fs.writeFileSync(path.join(cwd, '.codex/config.toml'), '# local\n');
    const profiles = ['sdlc'];
    install({ cwd, profiles, targets: ['agents-md'] });
    const rules = read('AGENTS.md');
    for (const targets of [['codex', 'agents-md'], ['codex'], ['agents-md']]) {
      install({ cwd, profiles, targets });
      assert.equal(read('AGENTS.md'), rules);
      assert.equal(exists('.agents/skills/sdlc/status.mjs'), targets.includes('codex'));
      assert.equal(exists('.codex/agents/sdlc-stage.toml'), targets.includes('codex'));
      assert.ok(exists('.ai-bootstrap/rules.mjs') && exists('.ai-bootstrap/rules.json'));
    }
    uninstall({ cwd, profiles });
    assert.equal(read('AGENTS.md'), notes);
    assert.equal(read('.codex/config.toml'), '# local\n');
  });

  it('writes every target and a lock file', () => {
    install({ cwd, profiles: ['sdlc'], targets: TARGET_NAMES });

    assert.ok(!exists('.claude/agents/code-reviewer.md'));
    assert.ok(!exists('.claude/agents/test-writer.md'));
    assert.ok(exists('.claude/skills/python-workflow/SKILL.md'));
    assert.ok(exists('.claude/skills/commit-message/SKILL.md'));
    assert.match(read('.claude/rules/typescript.md'), /^---\npaths: \["\*\*\/\*\.ts","\*\*\/\*\.mts"\]\n---/);
    assert.ok(!exists('.claude/rules/engineering.md'));

    assert.match(read('.github/agents/sdlc-reviewer.agent.md'), /^---\nname: "sdlc-reviewer"\ndescription: /);
    assert.doesNotMatch(read('.github/agents/sdlc-reviewer.agent.md'), /tools:/);
    assert.ok(!exists('.github/agents/test-writer.agent.md'));
    assert.match(read('.github/instructions/typescript.instructions.md'), /applyTo: "\*\*\/\*\.ts,\*\*\/\*\.mts"/);
    assert.ok(!exists('.github/copilot-instructions.md'));
    assert.ok(exists('.github/skills/commit-message/SKILL.md'));

    const agentsMd = read('AGENTS.md');
    assert.match(agentsMd, /## File-specific rules[\s\S]*node "\$\(git rev-parse --show-cdup\)\.ai-bootstrap\/rules\.mjs"/);
    assert.doesNotMatch(agentsMd, /## Engineering rules/);
    assert.doesNotMatch(agentsMd, /## TypeScript/, 'scoped rules are fetched by the script, not inlined');
    assert.ok(exists('.ai-bootstrap/rules.mjs'));
    assert.deepEqual(JSON.parse(read('.ai-bootstrap/rules.json')).map((r) => r.name).sort(), ['css', 'frontend-dom', 'javascript', 'javascript-async-ui', 'python', 'python-aws', 'python-code-review', 'python-lambda-errors', 'python-lambda-sqs', 'python-lambda-testing', 'python-logging', 'python-naming', 'python-testing', 'typescript']);

    const lock = readLock(cwd);
    assert.deepEqual(lock.profiles, ['sdlc']);
    assert.deepEqual(lock.targets, TARGET_NAMES);
    assert.deepEqual(lock.blocks, ['AGENTS.md']);
    assert.deepEqual(lock.hooks, ['.claude/settings.json']);
    assert.deepEqual(lock.settings, { '.claude/settings.json': { subagentPromptCacheTtl: '5m' } });
  });

  it('requires targets on the first install and reuses them later', () => {
    assert.throws(() => install({ cwd, profiles: ['architect'] }), /--target/);
    install({ cwd, profiles: ['architect'], targets: ['copilot'] });
    install({ cwd, profiles: ['developer'] });
    assert.deepEqual(readLock(cwd).targets, ['copilot']);
    assert.ok(!exists('.claude'));
    assert.ok(!exists('AGENTS.md'));
  });

  it('asks for --target when there is no terminal to prompt in', () => {
    const cli = spawnSync(process.execPath, [path.resolve('bin/ai-bootstrap.js'), 'install', 'developer', '-C', cwd], { input: '', encoding: 'utf8' });
    assert.equal(cli.status, 1);
    assert.match(cli.stderr, /--target claude/);
    assert.deepEqual(fs.readdirSync(cwd), []);
  });

  it('respects --target and is idempotent', () => {
    install({ cwd, profiles: ['developer'], targets: ['claude'] });
    assert.ok(!exists('AGENTS.md'));
    assert.ok(!exists('.github'));
    assert.equal(sync({ cwd }).changes.length, 0);
  });

  for (const explicit of [false, true]) {
    it(`removes ${explicit ? 'explicit' : 'inherited'} legacy base files and preserves user content`, () => {
      const profilesDir = path.join(cwd, 'legacy');
      const base = path.join(profilesDir, 'base');
      fs.mkdirSync(base, { recursive: true });
      fs.writeFileSync(path.join(base, 'manifest.json'), JSON.stringify({
        name: 'base', description: 'Legacy', agents: ['code-reviewer.md'], rules: ['engineering.md'],
      }));
      fs.writeFileSync(path.join(base, 'code-reviewer.md'), '---\ndescription: Review code\n---\nReview.');
      fs.writeFileSync(path.join(base, 'engineering.md'), '## Engineering rules\n');
      fs.mkdirSync(path.join(profilesDir, 'developer'));
      fs.writeFileSync(path.join(profilesDir, 'developer/manifest.json'), JSON.stringify({
        name: 'developer', description: 'Legacy developer', extends: ['base'],
      }));
      const notes = '# My project\n\nOwn notes.\n';
      fs.writeFileSync(path.join(cwd, 'AGENTS.md'), notes);
      const profiles = explicit ? ['base', 'developer'] : ['developer'];
      install({ cwd, profilesDir, profiles, targets: TARGET_NAMES });
      assert.match(read('AGENTS.md'), /^# My project\n\nOwn notes\.\n\n<!-- ai-bootstrap:begin -->/);
      assert.match(read('.github/copilot-instructions.md'), /## Engineering rules/);
      assert.equal(read('.claude/rules/engineering.md'), '## Engineering rules\n');
      const retired = Object.keys(readLock(cwd).files);
      assert.equal(retired.length, 4);

      if (explicit) uninstall({ cwd, profiles: ['base'] });
      else sync({ cwd });
      assert.ok(!retired.some(exists));
      assert.equal(read('AGENTS.md'), notes);
      assert.ok(!exists('.github/copilot-instructions.md'));
      assert.deepEqual(readLock(cwd).profiles, ['developer']);
      assert.ok(exists('.claude/skills/write-tests/SKILL.md'));
      assert.deepEqual(sync({ cwd }).changes, []);
    });
  }

  it('refuses to overwrite unmanaged or modified files without --force', () => {
    fs.mkdirSync(path.join(cwd, '.claude/agents'), { recursive: true });
    fs.writeFileSync(path.join(cwd, '.claude/agents/architect-analyst.md'), 'mine');
    assert.throws(() => install({ cwd, profiles: ['architect'], targets: ['claude'] }), ConflictError);
    assert.ok(!exists(LOCK_FILE), 'nothing is written when there are conflicts');

    install({ cwd, profiles: ['architect'], targets: ['claude'], force: true });
    const skill = '.claude/skills/architect/SKILL.md';
    fs.appendFileSync(path.join(cwd, skill), 'edit');
    assert.deepEqual(drift(cwd), [{ path: skill, state: 'modified' }]);
    assert.throws(() => uninstall({ cwd, profiles: ['architect'] }), ConflictError);
  });

  it('uninstall removes only what the profile brought and cleans empty dirs', () => {
    install({ cwd, profiles: ['architect'], targets: TARGET_NAMES });
    install({ cwd, profiles: ['developer'] });
    assert.ok(exists('.claude/skills/write-tests/SKILL.md'));
    uninstall({ cwd, profiles: ['developer'] });

    assert.ok(!exists('.claude/skills/write-tests/SKILL.md'));
    assert.ok(exists('.claude/agents/architect-analyst.md'), 'architect is still installed');

    uninstall({ cwd, profiles: [], all: true });
    assert.deepEqual(fs.readdirSync(cwd), []);
  });
});

describe('rules hook', () => {
  const settingsPath = () => path.join(cwd, '.claude/settings.json');
  const userSettings = {
    permissions: { allow: ['Bash(npm test)'] },
    hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo mine' }] }] },
  };

  it('merges into existing settings and removes only its own hook', () => {
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify(userSettings));

    install({ cwd, profiles: ['sdlc'], targets: ['claude'] });
    const settings = JSON.parse(read('.claude/settings.json'));
    assert.deepEqual(settings.permissions, userSettings.permissions);
    assert.equal(settings.hooks.PreToolUse.length, 3);
    assert.match(settings.hooks.PreToolUse[1].hooks[0].command, /\.ai-bootstrap\/rules\.mjs" --hook$/);
    assert.match(settings.hooks.PreToolUse[2].hooks[0].command, /\.ai-bootstrap\/hooks\/sdlc-hook\.mjs" PreToolUse$/);
    assert.equal(sync({ cwd }).changes.length, 0, 'hook is not added twice');

    uninstall({ cwd, profiles: ['sdlc'] });
    assert.deepEqual(JSON.parse(read('.claude/settings.json')), userSettings);
  });

  it('deletes settings.json it created once the hook is gone', () => {
    install({ cwd, profiles: ['sdlc'], targets: ['claude'] });
    assert.ok(exists('.claude/settings.json'));
    uninstall({ cwd, profiles: [], all: true });
    assert.deepEqual(fs.readdirSync(cwd), []);
  });

  it('renders a rule with `contains` without a native Claude file and states the condition elsewhere', () => {
    install({ cwd, profiles: ['sdlc'], targets: TARGET_NAMES });
    assert.ok(!exists('.claude/rules/python-aws.md'), 'Claude would load it for every .py file');
    assert.ok(exists('.claude/rules/python.md'));
    assert.match(read('.github/instructions/python-aws.instructions.md'), /---\n\nApplies only to files whose content matches `\\b\(boto3\|/);
    assert.match(read('AGENTS.md'), /- `python-aws`: `\*\*\/\*\.py`, content matching `\\b\(boto3/);
    const index = JSON.parse(read('.ai-bootstrap/rules.json'));
    assert.equal(index.find((r) => r.name === 'python-aws').contains, '\\b(boto3|botocore|aioboto3|requests|httpx|urllib3|aiohttp)\\b');
    assert.ok(!('contains' in index.find((r) => r.name === 'python')));
    assert.equal(JSON.parse(read('.claude/settings.json')).hooks.PreToolUse[0].matcher, 'Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell');
  });

  it('copies the profile hooks folder for Claude Code only', () => {
    install({ cwd, profiles: ['sdlc'], targets: ['claude'] });
    assert.ok(exists('.ai-bootstrap/hooks/sdlc-hook.mjs'));
    assert.ok(exists('.ai-bootstrap/hooks/lib/guards.mjs'));
    assert.equal(JSON.parse(read('.claude/settings.json')).hooks.PreToolUse[1].matcher, 'Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit|Agent|SubagentHandback');

    install({ cwd, profiles: [], targets: ['copilot', 'agents-md'] });
    assert.ok(!exists('.ai-bootstrap/hooks'));
    assert.ok(!exists('.claude/settings.json'));
    assert.ok(exists('.ai-bootstrap/rules.mjs'));
  });

  it('is not installed when there are no file-specific rules', () => {
    install({ cwd, profiles: ['developer'], targets: TARGET_NAMES });
    assert.ok(!exists('.claude/settings.json'));
    assert.ok(!exists('.ai-bootstrap'));
  });
});

describe('profile settings', () => {
  const profilesDir = () => path.join(cwd, 'profiles');
  const settingsPath = () => path.join(cwd, '.claude/settings.json');
  const writeProfile = (name, manifest) => {
    fs.mkdirSync(path.join(profilesDir(), name), { recursive: true });
    fs.writeFileSync(path.join(profilesDir(), name, 'manifest.json'), JSON.stringify({ name, description: 'test', ...manifest }));
  };
  const install_ = (profiles, options = {}) => install({ cwd, profiles, targets: ['claude'], profilesDir: profilesDir(), ...options });
  const sync_ = () => sync({ cwd, profilesDir: profilesDir() });
  const userSettings = { permissions: { allow: ['Bash(npm test)'] } };

  it('adds the keys next to the user settings and removes only them', () => {
    writeProfile('p', { settings: { subagentPromptCacheTtl: '5m' } });
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify(userSettings));

    install_(['p']);
    assert.deepEqual(JSON.parse(read('.claude/settings.json')), { ...userSettings, subagentPromptCacheTtl: '5m' });
    assert.equal(sync_().changes.length, 0);

    uninstall({ cwd, profiles: ['p'], profilesDir: profilesDir() });
    assert.deepEqual(JSON.parse(read('.claude/settings.json')), userSettings);
  });

  it('updates a key the profile changes and removes one it drops', () => {
    writeProfile('p', { settings: { subagentPromptCacheTtl: '5m' } });
    install_(['p']);
    writeProfile('p', { settings: { subagentPromptCacheTtl: '1h' } });
    sync_();
    assert.equal(JSON.parse(read('.claude/settings.json')).subagentPromptCacheTtl, '1h');

    writeProfile('p', {});
    sync_();
    assert.ok(!exists('.claude/settings.json'), 'the file is deleted once nothing is left in it');
  });

  it('a child profile overrides the parent key and keeps the others', () => {
    writeProfile('base', { settings: { subagentPromptCacheTtl: '5m', otherKey: 1 } });
    writeProfile('child', { extends: ['base'], settings: { subagentPromptCacheTtl: '1h' } });
    install_(['child']);
    assert.deepEqual(JSON.parse(read('.claude/settings.json')), { subagentPromptCacheTtl: '1h', otherKey: 1 });
  });

  it('stops at a key the user set to another value until --force', () => {
    writeProfile('p', { settings: { subagentPromptCacheTtl: '5m' } });
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify({ subagentPromptCacheTtl: '1h' }));

    assert.throws(() => install_(['p']), /setting "subagentPromptCacheTtl" was changed outside ai-bootstrap/);
    assert.ok(!exists(LOCK_FILE), 'nothing is written when there are conflicts');
    assert.equal(JSON.parse(read('.claude/settings.json')).subagentPromptCacheTtl, '1h');

    install_(['p'], { force: true });
    assert.equal(JSON.parse(read('.claude/settings.json')).subagentPromptCacheTtl, '5m');
  });

  it('does not remove a key the user changed after install', () => {
    writeProfile('p', { settings: { subagentPromptCacheTtl: '5m' } });
    install_(['p']);
    fs.writeFileSync(settingsPath(), JSON.stringify({ subagentPromptCacheTtl: '1h' }));

    assert.throws(() => uninstall({ cwd, profiles: ['p'], profilesDir: profilesDir() }), ConflictError);
    assert.equal(JSON.parse(read('.claude/settings.json')).subagentPromptCacheTtl, '1h');
  });

  it('rejects settings that are not an object or that set hooks', () => {
    for (const settings of [[], 'x', { hooks: {} }]) {
      writeProfile('p', { settings });
      assert.throws(() => plan({ profiles: ['p'], targets: ['claude'], profilesDir: profilesDir() }), /"settings" must be an object|"settings\.hooks" is managed by "hooks"/);
    }
  });

  it('leaves a key alone when it already had the wanted value, so uninstall keeps it', () => {
    writeProfile('p', { settings: { subagentPromptCacheTtl: '5m' } });
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify({ ...userSettings, subagentPromptCacheTtl: '5m' }));

    install_(['p']);
    assert.deepEqual(readLock(cwd).settings, {});
    uninstall({ cwd, profiles: ['p'], profilesDir: profilesDir() });
    assert.deepEqual(JSON.parse(read('.claude/settings.json')), { ...userSettings, subagentPromptCacheTtl: '5m' });
  });

  it('compares object values regardless of key order', () => {
    writeProfile('p', { settings: { env: { A: '1', B: '2' } } });
    install_(['p']);
    fs.writeFileSync(settingsPath(), JSON.stringify({ env: { B: '2', A: '1' } }));

    assert.doesNotThrow(() => sync_());
    assert.deepEqual(JSON.parse(read('.claude/settings.json')), { env: { A: '1', B: '2' } });
  });

  it('refuses a settings file that is not a JSON object', () => {
    writeProfile('p', { settings: { subagentPromptCacheTtl: '5m' } });
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), '[]');

    assert.throws(() => install_(['p']), /not a JSON object/);
    assert.equal(read('.claude/settings.json'), '[]');
    assert.ok(!exists(LOCK_FILE));
  });

  it('reports only the part of the settings file that changed', () => {
    writeProfile('p', { settings: { subagentPromptCacheTtl: '5m' } });
    install_(['p']);
    writeProfile('p', { settings: { subagentPromptCacheTtl: '1h' } });
    const [change] = sync_().changes;
    assert.equal(change.hook, false);
    assert.equal(change.settings, true);
  });
});

describe('rules.mjs', () => {
  const script = () => path.join(cwd, '.ai-bootstrap/rules.mjs');
  const run = (args, input) => spawnSync(process.execPath, [script(), ...args], { cwd, input, encoding: 'utf8' });

  beforeEach(() => install({ cwd, profiles: ['sdlc'], targets: ['agents-md'] }));

  it('prints the rules for the given files', () => {
    assert.match(run(['src/server.ts']).stdout, /## TypeScript/);
    assert.match(run(['README.md']).stdout, /No file-specific rules apply/);
    assert.match(run(['--list']).stdout, /^typescript: \*\*\/\*\.ts, \*\*\/\*\.mts/m);
  });

  it('picks the language rule by file path', () => {
    const names = (file) => [...run([file]).stdout.matchAll(/^## (\w+)$/gm)].map((m) => m[1]);
    assert.deepEqual(names('my_code.py'), ['Python']);
    assert.deepEqual(names('src/deep/app.mjs'), ['JavaScript']);
    assert.deepEqual(names('src/server.ts'), ['TypeScript']);
    assert.deepEqual(names('README.md'), []);
  });

  it('answers a Claude PreToolUse hook once per session', () => {
    const event = (file) =>
      JSON.stringify({ session_id: `test-${process.pid}-${Date.now()}`, cwd, tool_name: 'Edit', tool_input: { file_path: path.join(cwd, file) } });
    const first = event('src/a.ts');
    const output = JSON.parse(run(['--hook'], first).stdout);
    assert.equal(output.hookSpecificOutput.hookEventName, 'PreToolUse');
    assert.match(output.hookSpecificOutput.additionalContext, /## TypeScript/);
    assert.equal(run(['--hook'], first).stdout, '', 'same session gets the rule only once');
    assert.equal(run(['--hook'], event('docs/a.md')).stdout, '');
  });

  it('gives a subagent the rules the main conversation already saw', () => {
    const session = `test-${process.pid}-${Date.now()}-sub`;
    const event = (agent_id) => JSON.stringify({ session_id: session, agent_id, cwd, tool_name: 'Edit', tool_input: { file_path: path.join(cwd, 'src/a.ts') } });
    assert.match(run(['--hook'], event()).stdout, /## TypeScript/);
    assert.match(run(['--hook'], event('agent-1')).stdout, /## TypeScript/);
    assert.equal(run(['--hook'], event('agent-1')).stdout, '');
  });

  it('never fails the edit on bad input', () => {
    const result = run(['--hook'], 'not json');
    assert.equal(result.status, 0);
    assert.match(result.stderr, /ai-bootstrap rules hook/);
  });
});

describe('globToRegExp', () => {
  const cases = [
    ['**/*.ts', 'a.ts', true],
    ['**/*.ts', 'src/deep/a.ts', true],
    ['src/**', 'src/a/b.js', true],
    ['src/*.js', 'src/a/b.js', false],
    ['*.{ts,tsx}', 'a.tsx', true],
    ['a?.md', 'ab.md', true],
    ['a.md', 'aXmd', false],
  ];
  for (const [glob, file, expected] of cases) {
    it(`${glob} ${expected ? 'matches' : 'does not match'} ${file}`, () => assert.equal(globToRegExp(glob).test(file), expected));
  }
});

describe('rule frontmatter', () => {
  const profileWithRule = (frontmatter) => {
    const dir = path.join(cwd, 'profiles');
    fs.mkdirSync(path.join(dir, 'p', 'rules'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'p', 'manifest.json'), JSON.stringify({ name: 'p', description: 'test', rules: ['rules/r.md'] }));
    fs.writeFileSync(path.join(dir, 'p', 'rules', 'r.md'), `---\n${frontmatter}\n---\n\n## R\n`);
    return dir;
  };

  it('rejects an invalid `contains` and one without `paths`', () => {
    assert.throws(() => plan({ profiles: ['p'], targets: ['claude'], profilesDir: profileWithRule("paths:\n  - \"**/*.py\"\ncontains: '(boto3'") }), /"contains" is not a valid regular expression/);
    assert.throws(() => plan({ profiles: ['p'], targets: ['claude'], profilesDir: profileWithRule("contains: 'boto3'") }), /"contains" needs "paths"/);
  });
});

describe('profiles', () => {
  it('every bundled profile renders for every target', () => {
    for (const name of listProfiles()) plan({ profiles: [name], targets: TARGET_NAMES });
  });

  it('lists every sdlc skill folder in the manifest', () => {
    const root = path.join(import.meta.dirname, '..', 'profiles', 'sdlc');
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
    const dirs = fs.readdirSync(path.join(root, 'skills')).map((d) => `skills/${d}`).sort();
    assert.deepEqual([...manifest.skills].sort(), dirs);
  });

  it('sets the sdlc subagents to a 5 minute prompt cache in .claude/settings.json', () => {
    install({ cwd, profiles: ['sdlc'], targets: ['claude'] });
    assert.equal(JSON.parse(read('.claude/settings.json')).subagentPromptCacheTtl, '5m');
  });
});

describe('parseFrontmatter', () => {
  it('reads scalars, lists and block scalars', () => {
    const { data, body } = parseFrontmatter(
      '---\nname: a\ndescription: >\n  folded\n  text\nglobs:\n  - "*.ts"\n  - src/**\ntools: [Read, Grep]\nflag: true\n---\nbody\n',
    );
    assert.deepEqual(data, { name: 'a', description: 'folded text', globs: ['*.ts', 'src/**'], tools: ['Read', 'Grep'], flag: true });
    assert.equal(body, 'body\n');
  });

  it('returns the text unchanged when there is no frontmatter', () => {
    assert.deepEqual(parseFrontmatter('# Title\n'), { data: {}, body: '# Title\n' });
  });
});

describe('sdlc agents and rules', () => {
  const profiles = path.join(import.meta.dirname, '..', 'profiles');
  const roles = {
    stage: ['sdlc', 'sonnet', 'Read, Grep, Glob, Bash, Write, Edit, Skill'],
    explorer: ['sdlc-discovery', 'haiku', 'Read, Grep, Glob, Bash, Write, Edit'],
    implementer: ['sdlc-implement', 'sonnet', 'Read, Grep, Glob, Edit, Write, Bash'],
    verifier: ['sdlc-preflight', 'haiku', 'Read, Grep, Glob, Bash, Edit, Write'],
    reviewer: ['sdlc-review', 'sonnet', 'Read, Grep, Glob, Bash, Write'],
  };
  const instructions = (role) => fs.readFileSync(path.join(profiles, 'sdlc', 'skills', roles[role][0], `${role}.md`), 'utf8');

  it('keeps each SDLC agent a launcher for one installed skill role', () => {
    const agents = fs.readdirSync(path.join(profiles, 'sdlc', 'agents')).filter((f) => f.endsWith('.md'));
    assert.deepEqual(agents.sort(), Object.keys(roles).map((role) => `sdlc-${role}.md`).sort());
    install({ cwd, profiles: ['sdlc'], targets: ['claude', 'copilot'] });
    for (const [role, [skill, model, tools]] of Object.entries(roles)) {
      for (const [root, suffix] of [['.claude', '.md'], ['.github', '.agent.md']]) {
        const agent = `sdlc-${role}`;
        const { data, body } = parseFrontmatter(read(`${root}/agents/${agent}${suffix}`));
        assert.equal(data.name, agent);
        assert.equal(data.model, root === '.claude' ? model : undefined, agent);
        assert.equal(data.tools, root === '.claude' ? tools : undefined, agent);
        const entry = `skills/${skill}/${role}.md`;
        assertSkillLauncher(body, entry, agent);
        assert.ok(read(`${root}/skills/${skill}/SKILL.md`).includes(`](${role}.md)`), entry);
        const content = read(`${root}/${entry}`);
        assert.ok(content.includes(role === 'stage' ? '](artifacts.md)' : '](../sdlc/artifacts.md)'), entry);
      }
    }
  });

  it('loads initialization, stage routing and publication limits from the sdlc skill', () => {
    const stage = instructions('stage');
    assert.match(stage, /sdlc-init.*status\.mjs <TICKET>/);
    assert.match(stage, /<requested-skill>\/SKILL\.md/);
    assert.match(stage, /sdlc-ship.*blocked.*main session/);
    for (const outcome of ['done', 'delegate', 'question', 'blocked']) assert.ok(stage.includes(`- \`${outcome}\``));
  });

  it('routes review and restart through the same shipping handoff without requiring a digest', () => {
    const review = fs.readFileSync(path.join(profiles, 'sdlc/skills/sdlc-review/SKILL.md'), 'utf8');
    assert.match(review, /status: passed.*\.\.\/sdlc\/stage\.md#shipping-handoff/);
    const stage = instructions('stage');
    assert.match(stage, /## Shipping handoff\s+.*initialization or review.*stage 9/i);
    assert.match(stage, /minor findings.*latest.*final-report-N\.md/i);
    assert.match(stage, /without a matching digest.*read.*Comments/i);
  });

  it('allows repeat preflight to substantiate carried results before replacing the report', () => {
    const brief = fs.readFileSync(path.join(profiles, 'sdlc/skills/sdlc-preflight/SKILL.md'), 'utf8');
    assert.match(brief, /repeat check.*fix task.*prior.*preflight\.md/i);
    assert.doesNotMatch(brief, /prior preflight's frontmatter/);
    const verifier = instructions('verifier');
    assert.match(verifier, /Repeat run.*Working constraints.*Acceptance criteria/);
    assert.match(verifier, /previous.*preflight\.md.*Tasks.*Acceptance criteria.*Tests.*Post-deploy/);
    assert.match(verifier, /unaffected.*carried over/i);
    assert.match(verifier, /missing.*recheck/i);
  });

  it('separates expected Red evidence from unresolved failures in the preflight verdict', () => {
    const verifier = instructions('verifier');
    assert.match(verifier, /expected.*Red.*failure.*passing.*Green/i);
    assert.match(verifier, /setup error.*resolved only.*same test.*expected failure.*passing `Green`/i);
    assert.match(verifier, /checks expected to pass.*latest.*same check.*ledger/i);
    assert.match(verifier, /unresolved failure.*unmet/i);
    assert.match(verifier, /status: passed.*step 6/);
    assert.doesNotMatch(verifier, /a recorded run failed and|they are green/);
  });

  it('implementer and reviewer must look rules up with the script', () => {
    const shared = fs.readFileSync(path.join(profiles, 'sdlc', 'skills', 'sdlc', 'artifacts.md'), 'utf8');
    assert.match(shared, /### File-specific rules\s+.*mandatory.*node "\$\(git rev-parse --show-cdup\)\.ai-bootstrap\/rules\.mjs" <file>/);
    for (const role of ['implementer', 'reviewer']) {
      assert.ok(instructions(role).includes('../sdlc/artifacts.md#file-specific-rules'), role);
    }
  });

  it('implementer records the --names output and the verifier compares it through the fact sheet', () => {
    const implementer = instructions('implementer');
    assert.ok(implementer.includes('node "$(git rev-parse --show-cdup).ai-bootstrap/rules.mjs" --names <changed files>'));
    assert.match(implementer, /Rules applied \(from rules\.mjs --names\):/);
    const verifier = instructions('verifier');
    assert.ok(verifier.includes('node <settings>/skills/sdlc-preflight/facts.mjs <TICKET>'));
    assert.match(verifier, /"Rules applied"/);
    assert.match(verifier, /Do not run `rules\.mjs` without `--names`/);
  });

  it('installs the preflight fact sheet next to the preflight skill', () => {
    install({ cwd, profiles: ['sdlc'], targets: ['claude', 'copilot'] });
    assert.ok(exists('.claude/skills/sdlc-preflight/facts.mjs'));
    assert.ok(exists('.github/skills/sdlc-preflight/facts.mjs'));
  });

  it('plans docs with the code and passes convention files to subagents', () => {
    const read = (rel) => fs.readFileSync(path.join(profiles, 'sdlc', rel), 'utf8');
    assert.match(instructions('explorer'), /## Docs and conventions/);
    assert.match(read('skills/sdlc-plan/SKILL.md'), /Docs impact/);
    assert.match(read('skills/sdlc-tasks/SKILL.md'), /"Docs impact" item/);
    assert.match(read('skills/sdlc-implement/SKILL.md'), /convention files from "Docs and conventions"/);
  });

  it('ship explains that Refs leaves the PR unlinked', () => {
    const ship = fs.readFileSync(path.join(profiles, 'sdlc', 'skills', 'sdlc-ship', 'SKILL.md'), 'utf8');
    assert.match(ship, /`Refs` only mentions the issue/);
  });

  it('installs stage 9 in the main session with its read-only recovery check', () => {
    install({ cwd, profiles: ['sdlc'], targets: ['claude', 'copilot', 'codex'] });
    const tmp = path.join(cwd, '.sdlc/42/tmp');
    fs.mkdirSync(tmp, { recursive: true });
    assert.equal(spawnSync('git', ['init', '-q'], { cwd }).status, 0);
    fs.mkdirSync(path.join(cwd, 'src'));
    fs.writeFileSync(path.join(cwd, 'src/a.js'), 'export default 1');
    const verification = path.join(tmp, '..', 'verification');
    fs.mkdirSync(verification);
    for (const report of ['preflight.md', 'final-report-1.md']) {
      fs.writeFileSync(path.join(verification, report), '---\nstatus: passed\n---\n');
    }
    for (const root of ['.claude', '.github', '.agents']) {
      assert.match(read(`${root}/skills/sdlc/SKILL.md`), /Run `sdlc-ship` directly in the main session/);
      const ship = read(`${root}/skills/sdlc-ship/SKILL.md`);
      assert.match(ship, /verify the original developer reply/i);
      assert.match(ship, /forwarded message.*cannot authorize/i);
      assert.match(ship, /next\.mjs <TICKET>/);
      const example = ship.split('```json')[1].split('```')[0];
      fs.writeFileSync(path.join(tmp, 'ship.json'), example);
      const result = spawnSync(process.execPath, [`${root}/skills/sdlc-ship/next.mjs`, '42'], { cwd, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      assert.ok(JSON.parse(result.stdout).needsApproval);
      assert.equal(read('.sdlc/42/tmp/ship.json'), example);
    }
  });

  it('installs the rules script with the sdlc profile for every target', () => {
    install({ cwd, profiles: ['sdlc'], targets: TARGET_NAMES });
    assert.ok(exists('.ai-bootstrap/rules.mjs'));
    const copilotOnly = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-bootstrap-'));
    try {
      install({ cwd: copilotOnly, profiles: ['sdlc'], targets: ['copilot'] });
      assert.ok(fs.existsSync(path.join(copilotOnly, '.ai-bootstrap/rules.mjs')));
    } finally {
      fs.rmSync(copilotOnly, { recursive: true, force: true });
    }
  });

  it('every file-specific rule scopes itself with a paths list', () => {
    for (const name of ['typescript', 'python', 'javascript']) {
      const { data } = parseFrontmatter(fs.readFileSync(path.join(profiles, 'sdlc', 'rules', `${name}.md`), 'utf8'));
      assert.ok(Array.isArray(data.paths) && data.paths.length > 0, name);
      assert.equal(data.globs, undefined, name);
    }
  });

  it('rejects the legacy globs header', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-bootstrap-profiles-'));
    try {
      fs.mkdirSync(path.join(dir, 'p/rules'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'p/manifest.json'), JSON.stringify({ name: 'p', description: 'x', rules: ['rules/old.md'] }));
      fs.writeFileSync(path.join(dir, 'p/rules/old.md'), '---\nglobs: ["*.py"]\n---\nbody\n');
      assert.throws(() => plan({ profiles: ['p'], targets: ['claude'], profilesDir: dir }), /renamed to "paths"/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  describe('warnings about rules that cannot match', () => {
    let dir;
    const profile = (glob) => {
      fs.mkdirSync(path.join(dir, 'p/rules'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'p/manifest.json'), JSON.stringify({ name: 'p', description: 'x', rules: ['rules/r.md'] }));
      fs.writeFileSync(path.join(dir, 'p/rules/r.md'), `---\npaths:\n  - "${glob}"\n---\nbody\n`);
    };
    const warningsFor = (glob, { dryRun = false } = {}) => {
      profile(glob);
      return install({ cwd, profiles: ['p'], targets: ['agents-md'], profilesDir: dir, dryRun }).warnings;
    };

    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-bootstrap-profiles-'));
    });
    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    it('warns when the glob starts with a folder that does not exist', () => {
      const warnings = warningsFor('miniature-ai-guide/backend/**');
      assert.equal(warnings.length, 1);
      assert.equal(
        warnings[0],
        'rule "r": path "miniature-ai-guide/backend/**" starts with the folder "miniature-ai-guide/backend", which does not exist in this repository, so the rule will not apply',
      );
    });

    it('also warns on a dry run', () => {
      assert.equal(warningsFor('nope/**', { dryRun: true }).length, 1);
    });

    it('does not warn when the folder exists', () => {
      fs.mkdirSync(path.join(cwd, 'backend'));
      assert.deepEqual(warningsFor('backend/**'), []);
    });

    it('does not warn for globs that start with a wildcard', () => {
      for (const glob of ['**/backend/**', '**/*.py', '*.js', '{src,lib}/*.js']) assert.deepEqual(warningsFor(glob), [], glob);
    });

    it('checks a literal file path by its folder only', () => {
      fs.mkdirSync(path.join(cwd, 'docs'));
      assert.deepEqual(warningsFor('docs/guide.md'), []);
      assert.equal(warningsFor('missing/guide.md').length, 1);
    });

    it('ignores a leading ./', () => {
      assert.equal(warningsFor('./nope/**').length, 1);
    });

    it('does not warn for the bundled profiles in an empty repository', () => {
      assert.deepEqual(install({ cwd, profiles: ['sdlc'], targets: ['agents-md'] }).warnings, []);
    });
  });
});
