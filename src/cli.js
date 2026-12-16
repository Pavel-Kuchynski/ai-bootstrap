import path from 'node:path';
import readline from 'node:readline';
import { parseArgs } from 'node:util';
import { KINDS, listProfiles, loadManifest } from './catalog.js';
import { LOCK_FILE, drift, install, plan, readLock, sync, uninstall } from './installer.js';
import { TARGETS, TARGET_NAMES } from './targets.js';

const HELP = `Usage: ai-bootstrap <command> [options]

Commands:
  list                      Show available profiles
  install <profile...>      Install profiles (adds to already installed ones)
  uninstall <profile...>    Remove profiles; --all removes everything
  sync                      Re-render installed profiles (after upgrading the package)
  status                    Show installed profiles and locally changed files
  validate                  Check every profile in this package

Options:
  -t, --target <list>       Tools to install for, comma separated: ${TARGET_NAMES.join(', ')}
                            Asked interactively on the first install; later installs reuse the choice
  -C, --dir <path>          Repository to install into (default: current directory)
  -n, --dry-run             Show what would change without writing
  -f, --force               Overwrite files that were changed locally or not created by ai-bootstrap
      --all                 With uninstall: remove all profiles
  -h, --help                Show this help`;

const SYMBOLS = { create: '+', update: '~', remove: '-' };

export async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      target: { type: 'string', short: 't', multiple: true },
      dir: { type: 'string', short: 'C' },
      'dry-run': { type: 'boolean', short: 'n' },
      force: { type: 'boolean', short: 'f' },
      all: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  const [command, ...args] = positionals;
  const cwd = path.resolve(values.dir ?? process.cwd());
  const options = { cwd, force: values.force, dryRun: values['dry-run'] };
  const targets = values.target?.flatMap((t) => t.split(',')).map((t) => t.trim()).filter(Boolean);

  if (values.help || !command) {
    console.log(HELP);
    return 0;
  }
  switch (command) {
    case 'list':
      return list();
    case 'install':
      if (!args.length) throw new Error('install: specify at least one profile (see `ai-bootstrap list`)');
      return report(install({ ...options, profiles: args, targets: targets ?? (await askTargets(cwd)) }), options.dryRun);
    case 'uninstall':
      if (!args.length && !values.all) throw new Error('uninstall: specify profiles or --all');
      return report(uninstall({ ...options, profiles: args, all: values.all }), options.dryRun);
    case 'sync':
      return report(sync(options), options.dryRun);
    case 'status':
      return status(cwd);
    case 'validate':
      return validate();
    default:
      throw new Error(`unknown command "${command}"\n\n${HELP}`);
  }
}

// Only asked on the first install: afterwards the choice is kept in the lock file.
async function askTargets(cwd) {
  if (readLock(cwd).targets.length) return undefined;
  if (!process.stdin.isTTY) throw new Error(`choose the tools to install for with --target (${TARGET_NAMES.join(', ')}), e.g. --target claude`);
  console.log('Which AI tools do you use in this repository?');
  TARGET_NAMES.forEach((name, i) => console.log(`  ${i + 1}) ${TARGETS[name].label}`));
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.setPrompt('Enter numbers separated by commas (e.g. 1 or 1,3): ');
  rl.prompt();
  try {
    // The async iterator buffers lines, so pasted or piped answers are not lost.
    for await (const answer of rl) {
      const picked = answer.split(/[\s,]+/).filter(Boolean).map((v) => TARGET_NAMES[Number(v) - 1] ?? (TARGET_NAMES.includes(v) ? v : null));
      if (picked.length && picked.every(Boolean)) return [...new Set(picked)];
      console.log(`  please enter numbers from 1 to ${TARGET_NAMES.length}`);
      rl.prompt();
    }
  } finally {
    rl.close();
  }
  throw new Error('no tools chosen');
}

function list() {
  const names = listProfiles();
  const width = Math.max(...names.map((n) => n.length));
  for (const name of names) {
    const manifest = loadManifest(name);
    const counts = KINDS.map((k) => `${manifest[k].length} ${k}`).join(', ');
    const parents = manifest.extends.length ? `, extends ${manifest.extends.join(', ')}` : '';
    console.log(`${name.padEnd(width)}  ${manifest.description}\n${' '.repeat(width)}  (${counts}${parents})`);
  }
  return 0;
}

function report({ profiles, targets, changes, warnings }, dryRun) {
  for (const warning of warnings) console.warn(`warning: ${warning}`);
  for (const change of changes) console.log(`  ${SYMBOLS[change.action]} ${change.path}${change.block ? ' (managed block)' : change.hook && change.settings ? ' (hook, settings)' : change.hook ? ' (hook)' : change.settings ? ' (settings)' : ''}`);
  const summary = changes.length ? `${changes.length} change(s)` : 'up to date';
  const state = profiles.length ? `profiles: ${profiles.join(', ')}; targets: ${targets.join(', ')}` : 'nothing installed';
  console.log(`${dryRun ? '[dry run] ' : ''}${summary} — ${state}`);
  return 0;
}

function status(cwd) {
  const lock = readLock(cwd);
  if (!lock.profiles.length) {
    console.log(`nothing installed (no ${LOCK_FILE})`);
    return 0;
  }
  console.log(`package:  ${lock.package}\nprofiles: ${lock.profiles.join(', ')}\ntargets:  ${lock.targets.join(', ')}`);
  console.log(`files:    ${Object.keys(lock.files).length} + ${lock.blocks.length} managed block(s) + hooks in ${lock.hooks.length} file(s)`);
  const changed = drift(cwd);
  for (const { path: rel, state } of changed) console.log(`  ${state}: ${rel}`);
  return changed.length ? 1 : 0;
}

function validate() {
  let failed = 0;
  for (const name of listProfiles()) {
    try {
      const { warnings } = plan({ profiles: [name], targets: TARGET_NAMES });
      console.log(`ok    ${name}${warnings.map((w) => `\n      warning: ${w}`).join('')}`);
    } catch (error) {
      failed++;
      console.log(`FAIL  ${name}\n      ${error.message}`);
    }
  }
  return failed ? 1 : 0;
}
