import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFrontmatter } from './frontmatter.js';

export const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url));
export const PROFILES_DIR = path.join(PACKAGE_ROOT, 'profiles');
export const KINDS = ['agents', 'skills', 'rules'];
// Claude Code hook events a profile may register a script for.
export const HOOK_EVENTS = ['PreToolUse', 'PostToolUse', 'SubagentStart', 'SubagentStop', 'SessionStart', 'UserPromptSubmit', 'Stop'];
const HOOK_SCRIPT = /^hooks\/[\w./-]+\.mjs$/;

const NAME = /^[a-z0-9][a-z0-9-]*$/;

export function listProfiles(dir = PROFILES_DIR) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, 'manifest.json')))
    .map((e) => e.name)
    .sort();
}

export function loadManifest(name, dir = PROFILES_DIR) {
  const file = path.join(dir, name, 'manifest.json');
  if (!fs.existsSync(file)) throw new Error(`unknown profile "${name}"`);
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`profile "${name}": invalid manifest.json: ${error.message}`);
  }
  const errors = validateManifest(manifest, name);
  if (errors.length) throw new Error(`profile "${name}": ${errors.join('; ')}`);
  return { extends: [], agents: [], skills: [], rules: [], hooks: [], settings: {}, ...manifest, dir: path.dirname(file) };
}

function validateManifest(m, dirName) {
  const errors = [];
  if (m.name !== dirName) errors.push(`"name" must equal the directory name "${dirName}"`);
  if (typeof m.description !== 'string' || !m.description) errors.push('"description" is required');
  if (m.version !== undefined && typeof m.version !== 'string') errors.push('"version" must be a string');
  for (const key of ['extends', ...KINDS]) {
    if (m[key] !== undefined && !(Array.isArray(m[key]) && m[key].every((v) => typeof v === 'string'))) {
      errors.push(`"${key}" must be an array of strings`);
    }
  }
  if (m.hooks !== undefined) {
    if (!Array.isArray(m.hooks)) errors.push('"hooks" must be an array');
    else
      m.hooks.forEach((h, i) => {
        if (!HOOK_EVENTS.includes(h?.event)) errors.push(`"hooks[${i}].event" must be one of ${HOOK_EVENTS.join(', ')}`);
        if (h?.matcher !== undefined && typeof h.matcher !== 'string') errors.push(`"hooks[${i}].matcher" must be a string`);
        if (typeof h?.script !== 'string' || !HOOK_SCRIPT.test(h.script)) errors.push(`"hooks[${i}].script" must be a .mjs path under hooks/`);
      });
  }
  if (m.settings !== undefined) {
    if (typeof m.settings !== 'object' || m.settings === null || Array.isArray(m.settings)) errors.push('"settings" must be an object');
    else if ('hooks' in m.settings) errors.push('"settings.hooks" is managed by "hooks"');
  }
  return errors;
}

// Returns manifests in install order: parents (via "extends") before children, each once.
export function resolveProfiles(names, dir = PROFILES_DIR) {
  const ordered = [];
  const seen = new Set();
  const visit = (name, stack) => {
    if (stack.includes(name)) throw new Error(`profile cycle: ${[...stack, name].join(' -> ')}`);
    if (seen.has(name)) return;
    const manifest = loadManifest(name, dir);
    for (const parent of manifest.extends) visit(parent, [...stack, name]);
    seen.add(name);
    ordered.push(manifest);
  };
  for (const name of names) visit(name, []);
  return ordered;
}

// Later profiles override same-named items from earlier ones (a child overrides its parent).
// Hook scripts are copied with the whole hooks/ folder of their profile, so they can import helpers from it.
export function collectItems(manifests) {
  const maps = Object.fromEntries(KINDS.map((k) => [k, new Map()]));
  const warnings = [];
  const hooks = new Map();
  const hookFiles = new Map();
  const settings = {};
  for (const manifest of manifests) {
    Object.assign(settings, manifest.settings);
    for (const hook of manifest.hooks) {
      if (!fs.existsSync(path.join(manifest.dir, hook.script))) throw new Error(`profile "${manifest.name}": hook script ${hook.script} not found`);
      hooks.set(`${hook.event}:${hook.script}`, { event: hook.event, matcher: hook.matcher ?? '', script: hook.script });
      for (const rel of walk(path.join(manifest.dir, 'hooks'))) hookFiles.set(rel, path.join(manifest.dir, 'hooks', rel));
    }
    for (const kind of KINDS) {
      for (const rel of manifest[kind]) {
        const item = loadItem(kind, path.resolve(manifest.dir, rel), manifest.name);
        const previous = maps[kind].get(item.name);
        if (previous) warnings.push(`${kind.slice(0, -1)} "${item.name}" from "${manifest.name}" overrides the one from "${previous.profile}"`);
        maps[kind].set(item.name, item);
      }
    }
  }
  return {
    ...Object.fromEntries(KINDS.map((k) => [k, [...maps[k].values()]])),
    hooks: [...hooks.values()],
    hookFiles: [...hookFiles].map(([rel, source]) => ({ rel, source })),
    settings,
    warnings,
  };
}

export function walk(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return walk(path.join(dir, entry.name), rel);
    return entry.name === '.DS_Store' ? [] : [rel];
  });
}

function loadItem(kind, source, profile) {
  const where = `profile "${profile}": ${kind.slice(0, -1)} ${path.relative(PROFILES_DIR, source) || source}`;
  const isSkill = kind === 'skills';
  const file = isSkill ? path.join(source, 'SKILL.md') : source;
  if (!fs.existsSync(file)) throw new Error(`${where}: ${isSkill ? 'SKILL.md not found' : 'file not found'}`);
  if (!isSkill && !file.endsWith('.md')) throw new Error(`${where}: must be a .md file`);

  const name = isSkill ? path.basename(source) : path.basename(source, '.md');
  const text = fs.readFileSync(file, 'utf8');
  let parsed;
  try {
    parsed = parseFrontmatter(text);
  } catch (error) {
    throw new Error(`${where}: ${error.message}`);
  }
  const { data, body } = parsed;
  if (!NAME.test(name)) throw new Error(`${where}: name "${name}" must be kebab-case`);
  if (data.name !== undefined && data.name !== name) throw new Error(`${where}: frontmatter name "${data.name}" must match "${name}"`);
  if (kind === 'rules' && data.globs !== undefined) throw new Error(`${where}: frontmatter "globs" was renamed to "paths"`);
  if (kind === 'rules' && data.contains !== undefined) {
    if (typeof data.contains !== 'string' || !data.contains) throw new Error(`${where}: frontmatter "contains" must be a regular expression string`);
    if (data.paths === undefined) throw new Error(`${where}: frontmatter "contains" needs "paths"`);
    try {
      new RegExp(data.contains);
    } catch (error) {
      throw new Error(`${where}: frontmatter "contains" is not a valid regular expression: ${error.message}`);
    }
  }
  if (kind !== 'rules' && !data.description) throw new Error(`${where}: frontmatter "description" is required`);
  return { kind, name, profile, source, meta: data, body, text };
}
