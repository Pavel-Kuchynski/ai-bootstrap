import fs from 'node:fs';
import path from 'node:path';
import { walk } from './catalog.js';
import { renderFrontmatter } from './frontmatter.js';

const RULES_SCRIPT = new URL('../profiles/sdlc/agents/scripts/rules.mjs', import.meta.url);
const RULES_COMMAND = 'node "$(git rev-parse --show-cdup).ai-bootstrap/rules.mjs"';

// Each target turns the resolved items into outputs: whole files owned by ai-bootstrap,
// managed blocks inside files the user may also edit (AGENTS.md, copilot-instructions.md),
// or hooks and settings merged into a settings file.
export const TARGETS = {
  claude: {
    label: 'Claude Code / CodeMie Code (.claude/)',
    render: ({ agents, skills, rules, hooks, hookFiles, settings }) => [
      ...agents.map((a) => file(`.claude/agents/${a.name}.md`, a.text)),
      ...skills.flatMap((s) => skillFiles('.claude/skills', s)),
      // A rule with `contains` has no native file: Claude would load it for every path match, while the
      // hook and rules.mjs also check the content.
      ...rules.filter((r) => !r.meta.contains).map((r) => file(`.claude/rules/${r.name}.md`, renderFrontmatter({ paths: pathsOf(r) }) + r.body.trimStart())),
      // Native `paths` rules load when Claude works with matching files; the hook also
      // guarantees them right before an edit.
      ...rulesScript(rules),
      ...(rules.some(pathsOf)
        ? [hook('.claude/settings.json', 'PreToolUse', 'Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell', `node "$CLAUDE_PROJECT_DIR/.ai-bootstrap/rules.mjs" --hook`)]
        : []),
      // Profile hooks exist only in Claude Code; the other targets rely on the text instructions.
      ...hookFiles.map((f) => file(`.ai-bootstrap/hooks/${f.rel}`, fs.readFileSync(f.source))),
      ...hooks.map((h) => hook('.claude/settings.json', h.event, h.matcher, `node "$CLAUDE_PROJECT_DIR/.ai-bootstrap/${h.script}" ${h.event}`)),
      ...(Object.keys(settings).length ? [settingsValues('.claude/settings.json', settings)] : []),
    ],
  },
  copilot: {
    label: 'GitHub Copilot (.github/)',
    render: ({ agents, skills, rules }) => {
      const global = rules.filter((r) => !pathsOf(r));
      return [
        // Claude tool and model names mean nothing to Copilot, so only name/description carry over.
        ...agents.map((a) =>
          file(`.github/agents/${a.name}.agent.md`, renderFrontmatter({ name: a.name, description: a.meta.description }) + a.body.trimStart()),
        ),
        ...skills.flatMap((s) => skillFiles('.github/skills', s)),
        ...rules.filter(pathsOf).map((r) =>
          file(
            `.github/instructions/${r.name}.instructions.md`,
            renderFrontmatter({ applyTo: pathsOf(r).join(','), description: r.meta.description }) + containsNote(r) + r.body.trimStart(),
          ),
        ),
        ...(global.length ? [block('.github/copilot-instructions.md', joinRules(global))] : []),
        // Copilot applies `applyTo` itself; the script is for agents that look rules up by file path.
        ...rulesScript(rules),
      ];
    },
  },
  'agents-md': {
    label: 'AGENTS.md only (rules for Cursor and other agents)',
    render: ({ rules }) => agentsMdRules(rules),
  },
  codex: {
    label: 'OpenAI Codex (.agents/skills/, .codex/agents/, AGENTS.md)',
    render: ({ agents, skills, rules }) => [
      ...agents.map(codexAgent),
      ...skills.flatMap((s) => skillFiles('.agents/skills', s)),
      ...agentsMdRules(rules),
    ],
  },
};

export const TARGET_NAMES = Object.keys(TARGETS);

function codexAgent(agent) {
  // The bundled launchers refer to skills relative to the Claude or Copilot settings directory.
  const instructions = agent.body.trim().replace(
    /`(skills\/[^`]+)` in the installed assistant settings directory \(`\.claude\/` or `\.github\/`\)/g,
    '`.agents/$1`',
  );
  const fields = { name: agent.name, description: agent.meta.description, developer_instructions: instructions };
  // TOML basic strings use JSON escapes, but also require DEL to be escaped.
  const toml = Object.entries(fields)
    .map(([key, value]) => `${key} = ${JSON.stringify(String(value)).replace(/\x7f/g, '\\u007f')}`)
    .join('\n');
  return file(`.codex/agents/${agent.name}.toml`, `${toml}\n`);
}

// Scoped rules are fetched for the files the agent is about to edit.
function agentsMdRules(rules) {
  const global = rules.filter((r) => !pathsOf(r));
  const scoped = rules.filter(pathsOf);
  const sections = [global.length ? joinRules(global) : '', scoped.length ? scopedRulesInstruction(scoped) : ''].filter(Boolean);
  return [...(sections.length ? [block('AGENTS.md', sections.join('\n\n'))] : []), ...rulesScript(rules)];
}

export function pathsOf(rule) {
  const { paths } = rule.meta;
  const list = (Array.isArray(paths) ? paths : String(paths ?? '').split(',')).map((g) => g.trim()).filter(Boolean);
  return list.length ? list : undefined;
}

// Copilot matches only `applyTo` globs, so the content condition is stated in the rule itself.
function containsNote(rule) {
  return rule.meta.contains ? `Applies only to files whose content matches \`${rule.meta.contains}\`; ignore it for other files.\n\n` : '';
}

function joinRules(rules) {
  return rules.map((r) => r.body.trim()).join('\n\n');
}

function scopedRulesInstruction(rules) {
  const list = rules.map((r) => `- \`${r.name}\`: ${pathsOf(r).map((g) => `\`${g}\``).join(', ')}${r.meta.contains ? `, content matching \`${r.meta.contains}\`` : ''}${r.meta.description ? ` (${r.meta.description})` : ''}`);
  return [
    '## File-specific rules',
    'Some rules apply only to certain files. Before creating or editing files, run',
    `\`\`\`\n${RULES_COMMAND} <file> [<file>...]\n\`\`\``,
    'and follow the rules it prints. The script path is relative to your current folder (`git rev-parse --show-cdup` prints the way up to the repository root), so the command works from any subfolder. Rules by file pattern:',
    list.join('\n'),
  ].join('\n\n');
}

// The script and its rule index are shared by every target that needs them; plan() dedupes by path.
function rulesScript(rules) {
  const scoped = rules.filter(pathsOf);
  if (!scoped.length) return [];
  const index = scoped.map((r) => ({ name: r.name, description: r.meta.description, paths: pathsOf(r), ...(r.meta.contains ? { contains: r.meta.contains } : {}), body: r.body.trim() }));
  return [file('.ai-bootstrap/rules.mjs', fs.readFileSync(RULES_SCRIPT, 'utf8')), file('.ai-bootstrap/rules.json', `${JSON.stringify(index, null, 2)}\n`)];
}

function skillFiles(base, skill) {
  return walk(skill.source).map((rel) => file(`${base}/${skill.name}/${rel}`, fs.readFileSync(path.join(skill.source, rel))));
}

function file(relPath, content) {
  return { type: 'file', path: relPath, content: typeof content === 'string' ? Buffer.from(content.replace(/\r\n/g, '\n')) : content };
}

function block(relPath, content) {
  return { type: 'block', path: relPath, content: content.replace(/\r\n/g, '\n') };
}

function hook(relPath, event, matcher, command) {
  return { type: 'hook', path: relPath, event, matcher, command };
}

function settingsValues(relPath, values) {
  return { type: 'settings', path: relPath, values };
}
