#!/usr/bin/env node
// Installed by ai-bootstrap. Picks the file-specific rules that apply to the files an agent edits.
//
//   node .ai-bootstrap/rules.mjs <file...>   print the rules that apply to these files
//   node .ai-bootstrap/rules.mjs --names <file...>   print only the rule names, one line per file
//   node .ai-bootstrap/rules.mjs --list      list file-specific rules and their paths
//   node .ai-bootstrap/rules.mjs --check     list rules that match no tracked file of this repository
//   node .ai-bootstrap/rules.mjs --hook      Claude Code PreToolUse hook (reads the hook JSON from stdin)
//
// A rule with `contains` (a regular expression) applies only to matching files whose content matches it.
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

// The content a rule's `contains` pattern is checked against; null when the file does not exist yet.
export function readContent(abs) {
  try {
    return fs.readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
}

// The SQS rule's contains pattern finds candidates. Queue mentions alone say nothing about
// the consumer, and other event sources also use Records. Keep uncertain evidence visible.
function sqsDecision(text) {
  const records = /["']Records["']/.test(text);
  const typed = /\b(?:SQSEvent|SQSRecord)\b/.test(text);
  const handler = /^\s*(?:async\s+)?def\s+(?!test_)(?:(?:\w+_)?handler\s*\(|\w+\s*\(\s*event\b)/m.test(text);
  const typedHandler = /\bdef\s+(?!test_)\w+\s*\(\s*\w+\s*:\s*SQSEvent\b/.test(text);
  const readsRecords = /(?:\[|\.get\()\s*["']Records["']/.test(text);
  const payload = readsRecords && /["']body["']/.test(text);
  const explicit = /\b(?:aws:sqs|batchItemFailures|sqs_handler)\b/.test(text);
  const applies = typedHandler || payload || (handler && (readsRecords || typed || explicit));
  const signal = records ? 'Records' : typed ? 'SQS event type' : 'SQS reference';
  if (applies && /\b(?:aws_cdk|aws_sqs|AWS::SQS::Queue)\b/.test(text)) {
    return { applies, reason: `CDK infrastructure and handler evidence (${signal}) coexist. Check the consumer code.` };
  }
  if (applies && !payload && !typed && !explicit) {
    return { applies, reason: 'The handler reads Records without an SQS-specific marker. Check the event source.' };
  }
  if (!applies && (records || typed || handler)) {
    return { applies, reason: `${signal} alone does not establish an SQS consumer. Check the event source.` };
  }
  return { applies };
}

// Paths are relative to the repository root. A glob without "/" also matches the file name
// in any directory. Unknown content still gets all path matches before the first write.
export function resolveRules(files, rules, cwd = process.cwd(), contentOf = readContent) {
  const targets = files
    .map((f) => ({ abs: path.resolve(cwd, f), rel: path.relative(ROOT, path.resolve(cwd, f)).split(path.sep).join('/') }))
    .filter(({ rel }) => rel && !rel.startsWith('../') && !path.isAbsolute(rel));
  const contents = new Map();
  const content = (abs) => {
    if (!contents.has(abs)) contents.set(abs, contentOf(abs));
    return contents.get(abs);
  };
  const reviews = [];
  const matched = rules.filter((rule) => {
    let applies = false;
    for (const { abs, rel } of targets) {
      const inPath = rule.paths.some((glob) => {
        const re = globToRegExp(glob);
        return re.test(rel) || (!glob.includes('/') && re.test(path.posix.basename(rel)));
      });
      if (!inPath) continue;
      if (!rule.contains) return true;
      const text = content(abs);
      if (text !== null && !new RegExp(rule.contains).test(text)) continue;
      if (rule.name !== 'python-lambda-sqs') return true;
      // Check every candidate even after a match, so a later file's review note survives.
      const decision = text === null ? { applies: true } : sqsDecision(text);
      if (decision.reason) reviews.push(`Review \`${rel}\` for \`${rule.name}\` (${decision.applies ? 'required' : 'advisory'}). ${decision.reason}`);
      applies ||= decision.applies;
    }
    return applies;
  });
  return { matched, reviews };
}

export function matchRules(...args) {
  return resolveRules(...args).matched;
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

export function render(rules, files, reviews = []) {
  const header = rules.length ? `Project rules for ${files.map((f) => `\`${f}\``).join(', ')} (follow them in this change):` : 'No file-specific rules apply to these files.';
  return [header, ...reviews, ...rules.map((r) => r.body.trim())].join('\n\n');
}

// One line per file, so a task's "Rules applied" record can be compared with it line by line.
export function renderNames(rules, files, cwd = process.cwd()) {
  return files.map((f) => `${f}: ${matchRules([f], rules, cwd).map((r) => r.name).join('; ') || 'none'}`).join('\n');
}

function filesFromHookInput(input) {
  const toolInput = input.tool_input ?? {};
  return [toolInput.file_path, toolInput.notebook_path, ...(toolInput.edits ?? []).map((e) => e.file_path)].filter(Boolean);
}

// The content an edit will be judged by for `contains`: what is on disk plus what the edit writes.
function editContent(toolInput) {
  const written = [toolInput.content, toolInput.new_string, ...(toolInput.edits ?? []).map((e) => e.new_string)].filter((t) => typeof t === 'string');
  return (abs) => {
    const parts = [readContent(abs), ...written].filter((t) => t !== null);
    return parts.length ? parts.join('\n') : null;
  };
}

// The files of a `rules.mjs <file...>` call in a shell command, resolved against a preceding `cd`;
// null when the command does not print rule texts.
export function filesFromRulesCommand(command, cwd) {
  const tokens = [...command.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
  const at = tokens.findIndex((t) => /(^|[\\/])rules\.mjs$/.test(t));
  if (at < 0) return null;
  const args = [];
  for (const t of tokens.slice(at + 1)) {
    if (/^([;&|<>]|\d?>)/.test(t)) break;
    args.push(t);
  }
  if (!args.length || args[0].startsWith('-')) return null;
  const cd = tokens.slice(0, at).lastIndexOf('cd');
  return { files: args, cwd: cd >= 0 && tokens[cd + 1] ? path.resolve(cwd, tokens[cd + 1]) : cwd };
}

const slash = (p) => p.split(path.sep).join('/');
const SEEN_PREFIX = 'ai-bootstrap-rules-';
const DAY_MS = 24 * 60 * 60 * 1000;
// Claude Code passes a hook's additionalContext inline only up to 10,000 characters; a longer one is saved
// to a file and the agent sees a preview. Rules above this size are read through the script instead.
export const MAX_CONTEXT = 9500;

// Gives each rule to each agent once. Subagents share the session_id of the main conversation but have
// their own context, so they are keyed by agent_id too. Rules that fit are passed with the edit; rules
// too long for a hook make the first edit wait until the agent has run `rules.mjs <file>`, whose output
// arrives in full. That run marks the rules as seen, so they are never passed twice.
function hook(stdin) {
  const started = Date.now();
  const input = JSON.parse(stdin);
  const { output, result } = decide(input);
  if (output) process.stdout.write(JSON.stringify(output));
  writeLog({ hook: 'rules', event: 'PreToolUse', tool: input.tool_name ?? null, agent: input.agent_type ?? null, ms: Date.now() - started, results: result ? [result] : [] });
}

// The same hook log as the SDLC hooks (.ai-bootstrap/hooks/lib/log.mjs), kept here because this script is
// installed for every target: one JSON line per call in .sdlc/hook-log.jsonl when SDLC_HOOKS_LOG is set.
export function writeLog(entry, env = process.env) {
  if (!/^(1|true|on|yes)$/i.test(String(env.SDLC_HOOKS_LOG ?? '')) || !fs.existsSync(path.join(ROOT, '.sdlc'))) return;
  try {
    fs.appendFileSync(path.join(ROOT, '.sdlc', 'hook-log.jsonl'), `${JSON.stringify({ ts: new Date().toISOString(), ...entry })}\n`);
  } catch {}
}

// The hook output and what the log records: rules passed with the edit, an edit denied until the agent has
// read them, or rules marked as read after a rules.mjs run.
function decide(input) {
  const cwd = input.cwd ?? process.cwd();
  const toolInput = input.tool_input ?? {};
  const key = [input.session_id ?? 'default', input.agent_id].filter(Boolean).join('-');
  const seenFile = path.join(os.tmpdir(), `${SEEN_PREFIX}${String(key).replace(/[^\w-]/g, '_')}.json`);
  let seen = null;
  try {
    seen = JSON.parse(fs.readFileSync(seenFile, 'utf8'));
  } catch {}
  const markSeen = (rules) => {
    if (!seen) removeStaleSeenFiles();
    fs.writeFileSync(seenFile, JSON.stringify([...new Set([...(seen ?? []), ...rules.map((r) => r.name)])]));
  };

  if (input.tool_name === 'Bash' || input.tool_name === 'PowerShell') {
    const call = filesFromRulesCommand(String(toolInput.command ?? ''), cwd);
    if (!call) return {};
    const read = matchRules(call.files, loadRules(), call.cwd);
    markSeen(read);
    return { result: { check: 'rules', decision: 'mark', rules: read.map((r) => r.name) } };
  }

  const files = filesFromHookInput(input);
  const { matched, reviews } = resolveRules(files, loadRules(), cwd, editContent(toolInput));
  const fresh = matched.filter((r) => !(seen ?? []).includes(r.name));
  if (!fresh.length) return {};
  const names = fresh.map((r) => r.name);
  const shown = files.map((f) => path.relative(ROOT, path.resolve(cwd, f)).split(path.sep).join('/'));
  const text = render(fresh, shown, reviews);
  if (text.length <= MAX_CONTEXT) {
    markSeen(fresh);
    return { output: { hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: text } }, result: { check: 'rules', decision: 'context', rules: names, size: text.length } };
  }
  const reason = [
    `Project rules apply to ${shown.map((f) => `\`${f}\``).join(', ')}: ${names.join(', ')}.`,
    `They are too long to pass with the edit. Read them first, then repeat the edit:`,
    `node "${slash(path.join(HERE, 'rules.mjs'))}" ${files.map((f) => `"${slash(path.resolve(cwd, f))}"`).join(' ')}`,
  ].join('\n');
  return {
    output: { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } },
    result: { check: 'rules', decision: 'deny', rules: names, size: text.length, detail: `rules for ${shown.join(', ')} too long for the hook` },
  };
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
  // Unlike planning, this needs only the first hit, even for rules with per-file review notes.
  const unmatched = rules.filter((rule) => !files.some((file) => matchRules([file], [rule], ROOT).length));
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
  const { matched, reviews } = resolveRules(args, rules);
  console.log(render(matched, args, reviews));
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
      writeLog({ hook: 'rules', event: 'PreToolUse', error: error.message });
    }
  } else {
    process.exitCode = cli(args);
  }
}
