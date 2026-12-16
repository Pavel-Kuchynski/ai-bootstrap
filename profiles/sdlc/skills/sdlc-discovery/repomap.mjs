#!/usr/bin/env node
// Installed by ai-bootstrap with the sdlc-discovery skill. The code map keeps what earlier tickets
// learned about the code, so the explorer does not read it again:
//
//   node <settings>/skills/sdlc-discovery/repomap.mjs status
//   node <settings>/skills/sdlc-discovery/repomap.mjs stamp <area> [<area>...]
//
// <settings> is `.agents`, `.claude` or `.github`. The map is .sdlc/_repo/map.md (written by the explorer, local, never
// committed): areas, each with `- paths: `<glob>`` and an entry. `stamp` records the content of the files of
// an area in .sdlc/_repo/stamps.json, after the explorer checked the entry against the code. `status` compares
// the stamps with the files now: an area is valid while none of its files changed, stale when one did, and
// not verified before its first stamp. Only this script writes stamps.json.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchesAny, normalizePath } from '../sdlc-preflight/facts.mjs';

const MAX_CHANGED = 6;
const NAME = /^[a-z0-9][a-z0-9-]*$/;

export const mapPath = (root) => path.join(root, '.sdlc', '_repo', 'map.md');
const stampsPath = (root) => path.join(root, '.sdlc', '_repo', 'stamps.json');

// The areas of map.md: `### <name>`, a `- paths: `glob`, `glob`` line and an entry under it. A malformed area
// is reported in `problems` and left out of `areas`.
export function parseMap(text) {
  const areas = [];
  const problems = [];
  const seen = new Set();
  const blocks = (text ?? '').split(/\r?\n/).reduce((all, line) => {
    const heading = line.match(/^#{1,3}\s+(.*?)\s*$/);
    if (heading) all.push({ level: line.match(/^#+/)[0].length, title: heading[1], lines: [] });
    else all.at(-1)?.lines.push(line);
    return all;
  }, []);
  for (const block of blocks.filter((b) => b.level === 3)) {
    const name = block.title.replace(/`/g, '');
    const pathsLine = block.lines.find((l) => /^\s*[-*]\s*paths\s*:/i.test(l));
    const paths = pathsLine ? [...pathsLine.matchAll(/`([^`]+)`/g)].map((m) => normalizePath(m[1])) : [];
    const body = block.lines.filter((l) => l !== pathsLine && l.trim()).join('\n');
    const bad = !NAME.test(name) ? `area "${name}": the name is lowercase letters, digits and -`
      : seen.has(name) ? `area "${name}" is listed twice`
        : !paths.length ? `area "${name}" has no \`- paths: \`<glob>\`\` line`
          : !body ? `area "${name}" has no entry under its paths`
            : null;
    seen.add(name);
    if (bad) problems.push(bad);
    else areas.push({ name, paths, body });
  }
  return { areas, problems };
}

// The tracked and untracked, not ignored files of the repository, without .sdlc/.
export function repoFiles(root) {
  const result = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`git ls-files failed: ${result.stderr.trim()}`);
  const files = result.stdout.split('\0').map(normalizePath).filter((f) => f && !f.startsWith('.sdlc/') && fs.existsSync(path.join(root, f)));
  return [...new Set(files)].sort();
}

// Line endings do not count: a CRLF working copy and an LF one are the same content.
function hashFile(root, file) {
  try {
    const text = fs.readFileSync(path.join(root, file)).toString('latin1').replace(/\r\n/g, '\n');
    return crypto.createHash('sha1').update(text, 'latin1').digest('hex').slice(0, 10);
  } catch {
    return 'absent';
  }
}

const snapshot = (root, area, files) => Object.fromEntries(files.filter((f) => matchesAny(area.paths, f)).map((f) => [f, hashFile(root, f)]));
const changedFiles = (before, now) => [...new Set([...Object.keys(before), ...Object.keys(now)])].filter((f) => before[f] !== now[f]).sort();
export const areaOf = (areas, file) => areas.filter((a) => matchesAny(a.paths, file));

function readStamps(root) {
  try {
    return JSON.parse(fs.readFileSync(stampsPath(root), 'utf8'));
  } catch {
    return {};
  }
}

// { exists, areas: [{ name, paths, status: valid | stale | unstamped, files, changed }], problems, uncovered }
export function mapStatus(root) {
  if (!fs.existsSync(mapPath(root))) return { exists: false, areas: [], problems: [], uncovered: [] };
  const { areas, problems } = parseMap(fs.readFileSync(mapPath(root), 'utf8'));
  const files = repoFiles(root);
  const stamps = readStamps(root);
  const rows = areas.map((area) => {
    const now = snapshot(root, area, files);
    const stamp = stamps[area.name];
    const changed = stamp ? changedFiles(stamp.files, now) : [];
    if (!Object.keys(now).length) problems.push(`area "${area.name}": its paths match no file`);
    return { name: area.name, paths: area.paths, files: Object.keys(now).length, changed, status: !stamp ? 'unstamped' : changed.length ? 'stale' : 'valid' };
  });
  // The installed assistant settings and hooks are tooling, not code a ticket explores.
  const tooling = /^\.(claude|ai-bootstrap)\//;
  return { exists: true, areas: rows, problems, uncovered: files.filter((f) => !tooling.test(f) && !areaOf(areas, f).length) };
}

const list = (items, max = MAX_CHANGED) => `${items.slice(0, max).join(', ')}${items.length > max ? `, +${items.length - max} more` : ''}`;

// The status as short lines, for the explorer and for the command line.
export function render(st) {
  if (!st.exists) return ['No code map yet (.sdlc/_repo/map.md).'];
  const names = (status) => st.areas.filter((a) => a.status === status).map((a) => a.name);
  const lines = [];
  if (names('valid').length) lines.push(`- valid (no file changed since the entry was verified): ${list(names('valid'), 30)}`);
  for (const a of st.areas.filter((x) => x.status === 'stale')) lines.push(`- stale: ${a.name} (changed: ${list(a.changed)})`);
  if (names('unstamped').length) lines.push(`- not verified yet: ${list(names('unstamped'), 30)}`);
  for (const p of st.problems) lines.push(`- problem: ${p}`);
  if (st.uncovered.length) {
    const top = new Map();
    for (const f of st.uncovered) {
      const dir = f.includes('/') ? `${f.split('/')[0]}/` : '(root)';
      top.set(dir, (top.get(dir) ?? 0) + 1);
    }
    const folders = [...top].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([dir, n]) => `${dir} (${n})`);
    lines.push(`- ${st.uncovered.length} files are in no area: ${folders.join(', ')}`);
  }
  return lines.length ? lines : ['The code map has no areas yet.'];
}

// Records the files of the named areas as verified. Throws when an area is not in the map or matches no file.
export function stamp(root, names) {
  if (!fs.existsSync(mapPath(root))) throw new Error('.sdlc/_repo/map.md does not exist: write the entries first');
  const { areas, problems } = parseMap(fs.readFileSync(mapPath(root), 'utf8'));
  const files = repoFiles(root);
  const stamps = readStamps(root);
  const dirty = new Set(spawnSync('git', ['status', '--short'], { cwd: root, encoding: 'utf8' }).stdout.split('\n').map((l) => normalizePath(l.slice(3))).filter(Boolean));
  const warnings = [];
  for (const name of names) {
    const area = areas.find((a) => a.name === name);
    if (!area) throw new Error(`no valid area "${name}" in map.md (areas: ${areas.map((a) => a.name).join(', ') || 'none'}${problems.length ? `; problems: ${problems.join('; ')}` : ''})`);
    const now = snapshot(root, area, files);
    if (!Object.keys(now).length) throw new Error(`area "${name}": its paths match no file`);
    const changed = Object.keys(now).filter((f) => dirty.has(f));
    if (changed.length) warnings.push(`area "${name}" was stamped with uncommitted changes in ${list(changed)}: the next ticket sees it as stale if they are not in its base`);
    stamps[name] = { ts: new Date().toISOString(), files: now };
  }
  for (const name of Object.keys(stamps)) if (!areas.some((a) => a.name === name)) delete stamps[name];
  fs.mkdirSync(path.dirname(stampsPath(root)), { recursive: true });
  fs.writeFileSync(stampsPath(root), `${JSON.stringify(stamps)}\n`);
  return warnings;
}

function main(argv) {
  const [command, ...names] = argv;
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  const root = top.status === 0 ? top.stdout.trim() : '';
  if (!root || !fs.existsSync(path.join(root, '.sdlc'))) {
    console.error('repomap.mjs: no .sdlc/ folder in this repository');
    return 2;
  }
  try {
    if (command === 'status' && !names.length) {
      console.log(render(mapStatus(root)).join('\n'));
      return 0;
    }
    if (command === 'stamp' && names.length) {
      for (const warning of stamp(root, names)) console.error(`repomap.mjs: ${warning}`);
      console.log(`repomap.mjs: stamped ${names.join(', ')}`);
      return 0;
    }
  } catch (error) {
    console.error(`repomap.mjs: ${error.message}`);
    return 1;
  }
  console.error('usage: node <settings>/skills/sdlc-discovery/repomap.mjs status | stamp <area> [<area>...]');
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
