import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PACKAGE_ROOT, PROFILES_DIR, collectItems, resolveProfiles } from './catalog.js';
import { TARGETS, TARGET_NAMES, pathsOf } from './targets.js';

export const LOCK_FILE = '.ai-bootstrap.lock.json';
const BEGIN = '<!-- ai-bootstrap:begin -->';
const END = '<!-- ai-bootstrap:end -->';
const BLOCK = new RegExp(`\\n*${BEGIN}[\\s\\S]*?${END}\\n?`);
const HOOK_MARKER = '.ai-bootstrap/';
const PACKAGE = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'));

export class ConflictError extends Error {
  constructor(conflicts) {
    super(`refusing to touch files not in their installed state (use --force to overwrite):\n  ${conflicts.join('\n  ')}`);
    this.conflicts = conflicts;
  }
}

export function readLock(cwd) {
  const file = path.join(cwd, LOCK_FILE);
  const empty = { profiles: [], targets: [], files: {}, blocks: [], hooks: [] };
  return fs.existsSync(file) ? { ...empty, ...JSON.parse(fs.readFileSync(file, 'utf8')) } : empty;
}

// Renders the outputs for a set of profiles without touching the disk.
export function plan({ profiles, targets, profilesDir = PROFILES_DIR }) {
  const manifests = resolveProfiles(profiles, profilesDir);
  const { warnings, ...items } = collectItems(manifests);
  const outputs = new Map();
  for (const output of targets.flatMap((t) => TARGETS[t].render(items))) {
    const key = output.type === 'hook' ? `hook:${output.path}:${output.event}:${output.command}` : `${output.type}:${output.path}`;
    const previous = outputs.get(key);
    if (previous && output.type === 'file' && !previous.content.equals(output.content)) {
      throw new Error(`two targets write different content to ${output.path}`);
    }
    outputs.set(key, output);
  }
  return { manifests, warnings, rules: items.rules, outputs: [...outputs.values()] };
}

export function install({ cwd, profiles, targets, profilesDir = PROFILES_DIR, ...options }) {
  const unknown = (targets ?? []).filter((t) => !TARGET_NAMES.includes(t));
  if (unknown.length) throw new Error(`unknown target ${unknown.join(', ')} (known: ${TARGET_NAMES.join(', ')})`);
  const lock = readLock(cwd);
  const nextProfiles = unique([...lock.profiles, ...profiles]);
  // Targets are the user's choice: given explicitly, or the ones chosen at the first install.
  const nextTargets = targets?.length ? unique(targets) : lock.targets;
  if (!nextTargets.length) throw new Error(`choose the tools to install for with --target (${TARGET_NAMES.join(', ')})`);
  return apply({ cwd, lock, profiles: nextProfiles, targets: nextTargets, profilesDir, ...options });
}

export function uninstall({ cwd, profiles, all, ...options }) {
  const lock = readLock(cwd);
  if (!lock.profiles.length) throw new Error(`nothing is installed in ${cwd}`);
  const missing = profiles.filter((p) => !lock.profiles.includes(p));
  if (missing.length) throw new Error(`not installed: ${missing.join(', ')} (installed: ${lock.profiles.join(', ')})`);
  const next = all ? [] : lock.profiles.filter((p) => !profiles.includes(p));
  return apply({ cwd, lock, profiles: next, targets: lock.targets, ...options });
}

// Re-renders the installed profiles, e.g. after upgrading the package.
export function sync({ cwd, ...options }) {
  const lock = readLock(cwd);
  if (!lock.profiles.length) throw new Error(`nothing is installed in ${cwd}`);
  return apply({ cwd, lock, profiles: lock.profiles, targets: lock.targets, ...options });
}

// Lists installed files that no longer match the lock.
export function drift(cwd) {
  const { files } = readLock(cwd);
  return Object.entries(files).flatMap(([rel, hash]) => {
    const abs = path.join(cwd, rel);
    if (!fs.existsSync(abs)) return [{ path: rel, state: 'missing' }];
    return sha(fs.readFileSync(abs)) === hash ? [] : [{ path: rel, state: 'modified' }];
  });
}

function apply({ cwd, lock, profiles, targets, force = false, dryRun = false, profilesDir = PROFILES_DIR }) {
  const { outputs, warnings: planWarnings, rules } = profiles.length ? plan({ profiles, targets, profilesDir }) : { outputs: [], warnings: [], rules: [] };
  const warnings = [...planWarnings, ...deadPathWarnings(rules, cwd)];
  const changes = [];
  const conflicts = [];

  const files = {};
  for (const output of outputs.filter((o) => o.type === 'file')) {
    const hash = sha(output.content);
    files[output.path] = hash;
    const abs = path.join(cwd, output.path);
    const current = fs.existsSync(abs) ? sha(fs.readFileSync(abs)) : null;
    if (current === hash) continue;
    if (current && current !== lock.files[output.path] && !force) {
      conflicts.push(`${output.path}: ${lock.files[output.path] ? 'modified locally' : 'exists and is not managed by ai-bootstrap'}`);
    }
    changes.push({ action: current ? 'update' : 'create', path: output.path, content: output.content });
  }

  for (const [rel, hash] of Object.entries(lock.files)) {
    const abs = path.join(cwd, rel);
    if (rel in files || !fs.existsSync(abs)) continue;
    if (sha(fs.readFileSync(abs)) !== hash && !force) conflicts.push(`${rel}: modified locally, cannot remove`);
    changes.push({ action: 'remove', path: rel });
  }

  const blocks = new Map();
  for (const output of outputs.filter((o) => o.type === 'block')) {
    blocks.set(output.path, [blocks.get(output.path), output.content].filter(Boolean).join('\n\n'));
  }
  for (const rel of unique([...lock.blocks, ...blocks.keys()])) {
    const abs = path.join(cwd, rel);
    const exists = fs.existsSync(abs);
    const current = exists ? fs.readFileSync(abs, 'utf8') : '';
    const next = setBlock(current, blocks.get(rel));
    if (next === current || (!exists && next === null)) continue;
    changes.push({ action: next === null ? 'remove' : exists ? 'update' : 'create', path: rel, content: next, block: true });
  }

  const hooks = new Map();
  for (const output of outputs.filter((o) => o.type === 'hook')) hooks.set(output.path, [...(hooks.get(output.path) ?? []), output]);
  for (const rel of unique([...lock.hooks, ...hooks.keys()])) {
    const abs = path.join(cwd, rel);
    const exists = fs.existsSync(abs);
    let settings = {};
    try {
      settings = exists ? JSON.parse(fs.readFileSync(abs, 'utf8')) : {};
    } catch (error) {
      conflicts.push(`${rel}: invalid JSON, cannot update hooks (${error.message})`);
      continue;
    }
    const next = setHooks(settings, hooks.get(rel) ?? []);
    if (JSON.stringify(next) === JSON.stringify(settings) && exists) continue;
    if (!exists && !Object.keys(next).length) continue;
    const empty = !Object.keys(next).length;
    changes.push({ action: empty ? 'remove' : exists ? 'update' : 'create', path: rel, content: `${JSON.stringify(next, null, 2)}\n`, hook: true });
  }

  if (conflicts.length) throw new ConflictError(conflicts);

  if (!dryRun) {
    for (const change of changes) {
      const abs = path.join(cwd, change.path);
      if (change.action === 'remove') {
        fs.rmSync(abs, { force: true });
        pruneEmptyDirs(path.dirname(abs), cwd);
      } else {
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, change.content);
      }
    }
    writeLock(cwd, { profiles, targets, files, blocks: [...blocks.keys()], hooks: [...hooks.keys()] });
  }
  return { profiles, targets, changes, warnings };
}

// A glob that starts with a literal folder missing from the repository can never match.
// Globs that start with a wildcard have no such folder and are never reported.
function deadPathWarnings(rules, cwd) {
  return rules.flatMap((rule) =>
    (pathsOf(rule) ?? []).flatMap((glob) => {
      const segments = glob.replace(/^\.\//, '').split('/');
      const wild = segments.findIndex((s) => /[*?{]/.test(s));
      const folders = segments.slice(0, wild === -1 ? -1 : wild);
      if (!folders.length || fs.existsSync(path.join(cwd, ...folders))) return [];
      return [`rule "${rule.name}": path "${glob}" starts with the folder "${folders.join('/')}", which does not exist in this repository, so the rule will not apply`];
    }),
  );
}

// Our hooks are recognised by their command pointing into .ai-bootstrap/; everything else
// in the settings file is left as it is.
function setHooks(settings, entries) {
  const next = structuredClone(settings);
  const ours = (handler) => typeof handler.command === 'string' && handler.command.includes(HOOK_MARKER);
  for (const [event, groups] of Object.entries(next.hooks ?? {})) {
    if (!Array.isArray(groups)) continue;
    const kept = groups
      .map((group) => ({ ...group, hooks: (group.hooks ?? []).filter((h) => !ours(h)) }))
      .filter((group) => group.hooks.length);
    if (kept.length) next.hooks[event] = kept;
    else delete next.hooks[event];
  }
  for (const { event, matcher, command } of entries) {
    next.hooks ??= {};
    (next.hooks[event] ??= []).push({ matcher, hooks: [{ type: 'command', command }] });
  }
  if (next.hooks && !Object.keys(next.hooks).length) delete next.hooks;
  return next;
}

function setBlock(text, content) {
  const stripped = text.replace(BLOCK, '\n');
  if (content === undefined) return stripped.trim() ? `${stripped.trim()}\n` : null;
  const block = `${BEGIN}\n<!-- Managed by ai-bootstrap: edits inside this block are overwritten by \`npx @pavel-kuchynski/ai-bootstrap sync\`. -->\n\n${content.trim()}\n\n${END}`;
  if (BLOCK.test(text)) return text.replace(BLOCK, (match) => `${/^\n*/.exec(match)[0]}${block}\n`);
  return text.trim() ? `${text.trimEnd()}\n\n${block}\n` : `${block}\n`;
}

function writeLock(cwd, { profiles, targets, files, blocks, hooks }) {
  const file = path.join(cwd, LOCK_FILE);
  if (!profiles.length) return fs.rmSync(file, { force: true });
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
  const lock = { version: 1, package: `${PACKAGE.name}@${PACKAGE.version}`, profiles, targets, files: sorted, blocks: blocks.sort(), hooks: hooks.sort() };
  fs.writeFileSync(file, `${JSON.stringify(lock, null, 2)}\n`);
}

function pruneEmptyDirs(dir, root) {
  while (dir.startsWith(root) && dir !== root && fs.existsSync(dir) && !fs.readdirSync(dir).length) {
    fs.rmdirSync(dir);
    dir = path.dirname(dir);
  }
}

function sha(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function unique(values) {
  return [...new Set(values)];
}
