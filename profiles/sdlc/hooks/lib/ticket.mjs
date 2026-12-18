// What the SDLC hooks know about the repository: where .sdlc/ is, the ticket of the current branch,
// and the state of a ticket's artifacts. Everything is read lazily, so a hook that needs no git state runs none.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// <type>/<TICKET>-<slug>, as sdlc-issue creates it: feat/42-export-csv
export const BRANCH_TICKET = /^[^/]+\/(\d+)-/;

// The nearest folder at or above `start` that contains .sdlc/; null when there is none.
export function findRoot(start) {
  let dir = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(dir, '.sdlc'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function currentBranch(root) {
  const result = spawnSync('git', ['branch', '--show-current'], { cwd: root, encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : '';
}

export function context(input, env = process.env) {
  const cwd = input.cwd ?? process.cwd();
  let root = findRoot(env.CLAUDE_PROJECT_DIR ?? cwd) ?? findRoot(cwd);
  if (root && input.agent_type === 'sdlc-implementer') {
    const file = input.tool_input?.file_path;
    const local = findRoot(file ? path.dirname(path.resolve(cwd, file)) : cwd);
    const worktree = local && path.relative(root, local).split(path.sep).join('/');
    const match = worktree?.match(/^\.sdlc\/(\d+)\/tmp\/parallel\/task(\d+)$/);
    if (match && fs.existsSync(path.join(local, '.sdlc', match[1], 'tmp', 'parallel-worker.json'))) root = local;
  }
  let branch;
  return {
    cwd,
    root,
    agent: input.agent_type ?? null,
    get branch() {
      branch ??= root ? currentBranch(root) : '';
      return branch;
    },
    // The ticket of the current branch, when its .sdlc/<TICKET>/ folder exists.
    get ticket() {
      const n = this.branch.match(BRANCH_TICKET)?.[1];
      return n && fs.existsSync(path.join(root, '.sdlc', n)) ? n : null;
    },
  };
}

// A path relative to the root with forward slashes; null when it is outside the root.
export function relative(root, cwd, file) {
  const rel = path.relative(root, path.resolve(cwd, file)).split(path.sep).join('/');
  return !rel || rel.startsWith('../') || path.isAbsolute(rel) ? null : rel;
}

// .sdlc/<TICKET>/<artifact> -> { ticket, artifact }
export function artifactOf(rel) {
  const m = rel?.match(/^\.sdlc\/(\d+)\/(.+)$/);
  return m ? { ticket: m[1], artifact: m[2] } : null;
}

export function readArtifact(root, ticket, artifact) {
  const file = path.join(root, '.sdlc', ticket, artifact);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

export function frontmatter(text) {
  return text?.match(/^---\r?\n[\s\S]*?\r?\n---/)?.[0] ?? '';
}

export function status(text) {
  return frontmatter(text).match(/^status:\s*(\S+)/m)?.[1] ?? null;
}

// The highest final-report-N.md of a ticket: { n, status }, or null when there is none.
export function latestReport(root, ticket) {
  const dir = path.join(root, '.sdlc', ticket, 'verification');
  const numbers = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).map((f) => Number(f.match(/^final-report-(\d+)\.md$/)?.[1])).filter(Boolean);
  if (!numbers.length) return null;
  const n = Math.max(...numbers);
  return { n, status: status(readArtifact(root, ticket, `verification/final-report-${n}.md`)) };
}

// What the hooks remember between events of one ticket: when each subagent started and how often a stop
// was blocked. It lives in .sdlc/<TICKET>/tmp/, which is never committed.
export function readState(root, ticket) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, '.sdlc', ticket, 'tmp', 'hook-state.json'), 'utf8'));
  } catch {
    return { agents: {}, blocks: {} };
  }
}

export function writeState(root, ticket, state) {
  const dir = path.join(root, '.sdlc', ticket, 'tmp');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'hook-state.json'), JSON.stringify(state, null, 2));
}

// The file content an Edit, MultiEdit or Write would leave, given the current content.
export function contentAfter(toolName, toolInput, before) {
  if (toolName === 'Write') return toolInput.content ?? '';
  const edits = toolName === 'MultiEdit' ? (toolInput.edits ?? []) : [toolInput];
  let text = before ?? '';
  for (const e of edits) {
    if (typeof e.old_string !== 'string' || typeof e.new_string !== 'string') continue;
    text = e.replace_all ? text.split(e.old_string).join(e.new_string) : text.replace(e.old_string, () => e.new_string);
  }
  return text;
}
