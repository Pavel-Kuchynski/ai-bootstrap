import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFrontmatter } from './frontmatter.js';
import { TARGET_NAMES } from './targets.js';

export const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url));
export const PROFILES_DIR = path.join(PACKAGE_ROOT, 'profiles');
export const KINDS = ['agents', 'skills', 'rules'];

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
  return { extends: [], targets: [], agents: [], skills: [], rules: [], ...manifest, dir: path.dirname(file) };
}

function validateManifest(m, dirName) {
  const errors = [];
  if (m.name !== dirName) errors.push(`"name" must equal the directory name "${dirName}"`);
  if (typeof m.description !== 'string' || !m.description) errors.push('"description" is required');
  if (m.version !== undefined && typeof m.version !== 'string') errors.push('"version" must be a string');
  for (const key of ['extends', 'targets', ...KINDS]) {
    if (m[key] !== undefined && !(Array.isArray(m[key]) && m[key].every((v) => typeof v === 'string'))) {
      errors.push(`"${key}" must be an array of strings`);
    }
  }
  for (const target of m.targets ?? []) {
    if (!TARGET_NAMES.includes(target)) errors.push(`unknown target "${target}" (known: ${TARGET_NAMES.join(', ')})`);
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
export function collectItems(manifests) {
  const maps = Object.fromEntries(KINDS.map((k) => [k, new Map()]));
  const warnings = [];
  for (const manifest of manifests) {
    for (const kind of KINDS) {
      for (const rel of manifest[kind]) {
        const item = loadItem(kind, path.resolve(manifest.dir, rel), manifest.name);
        const previous = maps[kind].get(item.name);
        if (previous) warnings.push(`${kind.slice(0, -1)} "${item.name}" from "${manifest.name}" overrides the one from "${previous.profile}"`);
        maps[kind].set(item.name, item);
      }
    }
  }
  return { ...Object.fromEntries(KINDS.map((k) => [k, [...maps[k].values()]])), warnings };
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
  if (kind !== 'rules' && !data.description) throw new Error(`${where}: frontmatter "description" is required`);
  return { kind, name, profile, source, meta: data, body, text };
}
