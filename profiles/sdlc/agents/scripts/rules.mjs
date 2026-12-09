#!/usr/bin/env node
// Installed by ai-bootstrap. Picks the file-specific rules that apply to the files an agent edits.
//
//   node .ai-bootstrap/rules.mjs <file...>   print the rules that apply to these files
//   node .ai-bootstrap/rules.mjs --names <file...>   print only the rule names, one line per file
//   node .ai-bootstrap/rules.mjs --list      list file-specific rules and their paths
//   node .ai-bootstrap/rules.mjs --check     list rules that match no tracked file of this repository
//   node .ai-bootstrap/rules.mjs --hook      Claude Code PreToolUse hook (reads the hook JSON from stdin)
//
// Rules are read from rules.json next to this file. Do not edit either file by hand:
// change the rule in the ai-bootstrap profile and run `npx @pavel-kuchynski/ai-bootstrap sync`.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);

export function loadRules() {
  return JSON.parse(fs.readFileSync(path.join(HERE, 'rules.json'), 'utf8'));
}

// Paths are matched relative to the repository root. A glob without "/" also matches the
// file name in any directory, so "*.ts" behaves like "**/*.ts".
export function matchRules(files, rules, cwd = process.cwd()) {
  const relative = files
    .map((f) => path.relative(ROOT, path.resolve(cwd, f)).split(path.sep).join('/'))
    .filter((rel) => rel && !rel.startsWith('../') && !path.isAbsolute(rel));
  return rules.filter((rule) =>
    rule.paths.some((glob) => {
      const re = globToRegExp(glob);
      return relative.some((rel) => re.test(rel) || (!glob.includes('/') && re.test(path.posix.basename(rel))));
    }),
  );
}

export function globToRegExp(glob) {
  return new RegExp(`^${globSource(glob.replace(/^\.\//, ''))}$`);
}

function globSource(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      i++;
      if (glob[i + 1] === '/') {
        i++;
        re += '(?:.*/)?';
      } else {
        re += '.*';
      }
    } else if (c === '*') {
      re += '[^/]*';
    } else if (c === '?') {
      re += '[^/]';
    } else if (c === '{' && glob.indexOf('}', i) > i) {
      const end = glob.indexOf('}', i);
      re += `(?:${glob.slice(i + 1, end).split(',').map(globSource).join('|')})`;
      i = end;
    } else {
      re += c.replace(/[.+^$(){}|[\]\\]/g, '\\$&');
    }
  }
  return re;
}

export function render(rules, files) {
  const header = `Project rules for ${files.map((f) => `\`${f}\``).join(', ')} (follow them in this change):`;
  return [header, ...rules.map((r) => r.body.trim())].join('\n\n');
}

// One line per file, so a task's "Rules applied" record can be compared with it line by line.
export function renderNames(rules, files, cwd = process.cwd()) {
  return files.map((f) => `${f}: ${matchRules([f], rules, cwd).map((r) => r.name).join('; ') || 'none'}`).join('\n');
}

function filesFromHookInput(input) {
  const toolInput = input.tool_input ?? {};
  return [toolInput.file_path, toolInput.notebook_path, ...(toolInput.edits ?? []).map((e) => e.file_path)].filter(Boolean);
}

const SEEN_PREFIX = 'ai-bootstrap-rules-';
const DAY_MS = 24 * 60 * 60 * 1000;

// Injects each rule once per agent so repeated edits of the same kind of file stay cheap. Subagents share
// the session_id of the main conversation but have their own context, so they are keyed by agent_id too.
function hook(stdin) {
  const input = JSON.parse(stdin);
  const files = filesFromHookInput(input);
  const cwd = input.cwd ?? process.cwd();
  const matched = matchRules(files, loadRules(), cwd);
  const key = [input.session_id ?? 'default', input.agent_id].filter(Boolean).join('-');
  const seenFile = path.join(os.tmpdir(), `${SEEN_PREFIX}${String(key).replace(/[^\w-]/g, '_')}.json`);
  let seen = null;
  try {
    seen = JSON.parse(fs.readFileSync(seenFile, 'utf8'));
  } catch {}
  const fresh = matched.filter((r) => !(seen ?? []).includes(r.name));
  if (!fresh.length) return;
  if (!seen) removeStaleSeenFiles();
  fs.writeFileSync(seenFile, JSON.stringify([...(seen ?? []), ...fresh.map((r) => r.name)]));
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: render(fresh, files.map((f) => path.relative(ROOT, path.resolve(cwd, f)).split(path.sep).join('/'))) } }));
}

// Runs when an agent sees its first rule, so the temp folder is scanned rarely.
function removeStaleSeenFiles() {
  const dir = os.tmpdir();
  for (const name of fs.readdirSync(dir).filter((n) => n.startsWith(SEEN_PREFIX))) {
    try {
      const file = path.join(dir, name);
      if (Date.now() - fs.statSync(file).mtimeMs > DAY_MS) fs.rmSync(file);
    } catch {}
  }
}

// Information only: a rule for a language the repository does not use is expected to match nothing.
function check(rules) {
  const listed = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' });
  if (listed.status !== 0) {
    console.error('rules.mjs --check needs a git repository: git ls-files failed');
    return 1;
  }
  const files = listed.stdout.split('\0').filter(Boolean);
  const unmatched = rules.filter((rule) => !matchRules(files.map((f) => path.join(ROOT, f)), [rule], ROOT).length);
  console.log(`${rules.length - unmatched.length} of ${rules.length} rules match at least one file of this repository (${files.length} files checked).`);
  if (unmatched.length) {
    console.log('No file in this repository matches:');
    for (const r of unmatched) console.log(`  ${r.name}: ${r.paths.join(', ')}`);
  }
  return 0;
}

function cli(args) {
  const rules = loadRules();
  if (args[0] === '--list') {
    for (const r of rules) console.log(`${r.name}: ${r.paths.join(', ')}${r.description ? ` — ${r.description}` : ''}`);
    return 0;
  }
  if (args[0] === '--check') return check(rules);
  if (args[0] === '--names' && args.length > 1) {
    console.log(renderNames(rules, args.slice(1)));
    return 0;
  }
  if (!args.length || args[0].startsWith('-')) {
    console.error('usage: node .ai-bootstrap/rules.mjs <file...> | --names <file...> | --list | --check | --hook');
    return 1;
  }
  const matched = matchRules(args, rules);
  console.log(matched.length ? render(matched, args) : 'No file-specific rules apply to these files.');
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === '--hook') {
    // A failing hook must never block the edit: report on stderr and exit 0.
    try {
      hook(fs.readFileSync(0, 'utf8'));
    } catch (error) {
      console.error(`ai-bootstrap rules hook: ${error.message}`);
    }
  } else {
    process.exitCode = cli(args);
  }
}
