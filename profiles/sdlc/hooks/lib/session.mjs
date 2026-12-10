// SessionStart and UserPromptSubmit: the environment facts and the ticket status, so the orchestrator
// does not check them by hand (sdlc skill, steps 2 and 3; artifacts.md, "Environment").
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { logEnabled } from './log.mjs';
import { loadSkillScript } from './subagents.mjs';
import { BRANCH_TICKET, currentBranch } from './ticket.mjs';

// Where the GitHub CLI installs on Windows when it is not on the PATH of the agent's shell.
const GH_CANDIDATES = ['C:\\Program Files\\GitHub CLI\\gh.exe', 'C:\\Program Files (x86)\\GitHub CLI\\gh.exe'];

const sh = (cmd, args, cwd, timeout = 5000) => spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout, windowsHide: true });

// The repository a session works in: the folder with .sdlc/, or the git root when the branch is a ticket branch.
function sessionRoot(ctx) {
  if (ctx.root) return ctx.root;
  const top = sh('git', ['rev-parse', '--show-toplevel'], ctx.cwd).stdout?.trim();
  return top && BRANCH_TICKET.test(currentBranch(top)) ? path.resolve(top) : null;
}

export function findGh(env = process.env) {
  const onPath = spawnSync('gh', ['--version'], { encoding: 'utf8', timeout: 5000, windowsHide: true, env: { ...process.env, PATH: env.PATH ?? process.env.PATH } });
  if (onPath.status === 0) return { path: 'gh', onPath: true };
  const candidates = env.SDLC_GH_CANDIDATES ? env.SDLC_GH_CANDIDATES.split(path.delimiter) : GH_CANDIDATES;
  const found = candidates.find((c) => fs.existsSync(c));
  return found ? { path: found, onPath: false } : null;
}

export async function sessionStart(input, ctx, env = process.env) {
  const root = sessionRoot(ctx);
  if (!root) return null;
  const branch = currentBranch(root);
  const ticket = branch.match(BRANCH_TICKET)?.[1];
  const lines = ['SDLC environment, checked by a hook at session start (sdlc skill, step 2):'];
  lines.push(`- branch \`${branch || 'detached HEAD'}\`${ticket ? `, ticket ${ticket}${fs.existsSync(path.join(root, '.sdlc', ticket)) ? '' : ` (no .sdlc/${ticket}/ yet)`}` : ', not a ticket branch'}`);
  // A path inside the folder: `.sdlc/` in .gitignore matches only a directory, and the folder may not exist yet.
  const ignored = sh('git', ['check-ignore', '-q', '.sdlc/probe'], root).status === 0;
  lines.push(`- .sdlc/ ignored by git: ${ignored ? 'yes' : 'NO: add .sdlc/ to .gitignore (if the developer agrees) or .git/info/exclude'}`);

  const gh = findGh(env);
  if (!gh) {
    lines.push('- gh: not found; ask the developer to install it or to paste the data you need');
  } else {
    const auth = sh(gh.path, ['auth', 'status'], root, 8000);
    let where = gh.onPath ? 'on PATH' : `not on PATH, found at \`${gh.path}\``;
    if (!gh.onPath && env.CLAUDE_ENV_FILE) {
      fs.appendFileSync(env.CLAUDE_ENV_FILE, `export PATH="$PATH:${toBashPath(path.dirname(gh.path))}"\n`);
      where += '; added to PATH for Bash';
    }
    lines.push(`- gh: ${where}; ${auth.status === 0 ? 'authenticated' : 'NOT authenticated: ask the developer to run `gh auth login`'}`);
  }

  const autocrlf = sh('git', ['config', 'core.autocrlf'], root).stdout?.trim() || 'unset';
  const attributes = path.join(root, '.gitattributes');
  const eol = fs.existsSync(attributes) ? fs.readFileSync(attributes, 'utf8').split(/\r?\n/).filter((l) => /\b(eol|text)\b/.test(l) && !l.startsWith('#')) : [];
  lines.push(`- line endings: core.autocrlf=${autocrlf}; .gitattributes: ${eol.length ? eol.map((l) => `\`${l.trim()}\``).join(', ') : 'no eol or text rules'}${autocrlf === 'true' ? ' (CRLF working copy: see "Line endings" in artifacts.md)' : ''}`);

  lines.push(`- hook log: ${logEnabled(env) ? 'on (.sdlc/hook-log.jsonl)' : 'OFF: nothing records which checks fire; restart Claude Code with SDLC_HOOKS_LOG=1 if the developer wants an audit trail of this ticket (tell them once)'}`);

  if (ticket && fs.existsSync(path.join(root, '.sdlc', ticket))) {
    const status = await statusLine(root, ticket);
    if (status) lines.push('', status);
  }
  return lines.join('\n');
}

// C:\Program Files\GitHub CLI -> /c/Program Files/GitHub CLI, the form Git Bash expects in PATH.
function toBashPath(dir) {
  return dir.replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`).replace(/\\/g, '/');
}

async function statusLine(root, ticket) {
  const status = await loadSkillScript(root, 'sdlc/status.mjs');
  return status ? status.renderStatus(status.ticketStatus(root, ticket)) : null;
}

// Subagent completions also arrive as prompts; only the developer's prompts get the status line.
export async function userPromptSubmit(input, ctx) {
  if (!ctx.ticket || /^\s*<task-notification>/.test(String(input.prompt ?? ''))) return null;
  return statusLine(ctx.root, ctx.ticket);
}
