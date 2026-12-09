// Splits a Bash or PowerShell command line into simple commands, enough to recognise git and gh calls.
// It is not a shell parser: the SDLC hooks guard against agent mistakes, not against deliberate evasion.

const WRAPPERS = new Set(['sudo', 'command', 'env', 'time', 'nohup', 'exec', '(', '{', '!']);

// Returns one token array per simple command, split on && || ; | & and newlines outside quotes.
export function commands(line) {
  const result = [];
  let tokens = [];
  let token = null;
  let quote = null;
  const endToken = () => {
    if (token !== null) tokens.push(token);
    token = null;
  };
  const endCommand = () => {
    endToken();
    if (tokens.length) result.push(tokens);
    tokens = [];
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = null;
      // Bash escapes only these inside double quotes; a Windows path keeps its backslashes.
      else if (c === '\\' && quote === '"' && '"\\$`'.includes(line[i + 1] ?? '')) token += line[++i];
      else token += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      token ??= '';
    } else if (c === '\\' && i + 1 < line.length && line[i + 1] === '\n') {
      i++;
    } else if (c === ';' || c === '|' || c === '&' || c === '\n') {
      endCommand();
      if ((c === '|' || c === '&') && line[i + 1] === c) i++;
    } else if (/\s/.test(c)) {
      endToken();
    } else {
      token = (token ?? '') + c;
    }
  }
  endCommand();
  return result.map(stripPrefix).filter((t) => t.length);
}

function stripPrefix(tokens) {
  let i = 0;
  while (i < tokens.length && (WRAPPERS.has(tokens[i]) || /^[A-Za-z_]\w*=/.test(tokens[i]))) i++;
  return tokens.slice(i);
}

// "C:\Program Files\Git\cmd\git.exe" -> "git"
export function program(tokens) {
  return (tokens[0] ?? '').split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, '');
}

const GIT_VALUE_OPTIONS = new Set(['-c', '-C', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env']);

// git [global options] <sub> <args...> -> { sub, args }; null for anything that is not git.
export function gitCall(tokens) {
  if (program(tokens) !== 'git') return null;
  let i = 1;
  while (i < tokens.length && tokens[i].startsWith('-')) i += GIT_VALUE_OPTIONS.has(tokens[i]) ? 2 : 1;
  return i < tokens.length ? { sub: tokens[i], args: tokens.slice(i + 1) } : null;
}

// gh <group> <action> <args...> -> { group, action, args }
export function ghCall(tokens) {
  if (program(tokens) !== 'gh' || tokens.length < 3) return null;
  return { group: tokens[1], action: tokens[2], args: tokens.slice(3) };
}

// The values of an option given as `--name value`, `--name=value` or `-n value`; short flags may be bundled (`-am "msg"`).
export function optionValues(args, names) {
  const values = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const eq = arg.indexOf('=');
    if (arg.startsWith('--') && eq > 0 && names.includes(arg.slice(0, eq))) values.push(arg.slice(eq + 1));
    else if (names.includes(arg) && i + 1 < args.length) values.push(args[++i]);
    else if (/^-[a-zA-Z]{2,}$/.test(arg) && names.includes(`-${arg.at(-1)}`) && i + 1 < args.length) values.push(args[++i]);
  }
  return values;
}

// True when a short flag is present on its own or bundled (`-a`, `-am`), or its long form is given.
export function hasFlag(args, short, long) {
  return args.some((a) => a === long || a === `-${short}` || (/^-[a-zA-Z]+$/.test(a) && a.slice(1).includes(short)));
}
