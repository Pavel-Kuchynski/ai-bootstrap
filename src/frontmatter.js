const FENCE = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

export function parseFrontmatter(text) {
  const match = FENCE.exec(text);
  if (!match) return { data: {}, body: text };
  return { data: parseYaml(match[1]), body: text.slice(match[0].length) };
}

// Values are emitted as JSON, which is valid YAML flow syntax.
export function renderFrontmatter(data) {
  const entries = Object.entries(data).filter(
    ([, value]) => value !== undefined && value !== '' && !(Array.isArray(value) && !value.length),
  );
  if (!entries.length) return '';
  return `---\n${entries.map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join('\n')}\n---\n\n`;
}

// Covers the YAML subset used in agent/skill/rule frontmatter: scalars, inline and block
// lists, and |/> block scalars. Nested maps are kept as raw text; we only read top-level keys.
function parseYaml(source) {
  const data = {};
  const lines = source.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const kv = /^([A-Za-z0-9_.-]+):(?:\s+(.*))?$/.exec(line);
    if (!kv) throw new Error(`unsupported frontmatter line: "${line}"`);
    const [, key] = kv;
    const value = (kv[2] ?? '').trim();
    const nested = [];
    while (i + 1 < lines.length && (/^\s/.test(lines[i + 1]) || !lines[i + 1].trim())) nested.push(lines[++i]);
    const content = nested.filter((l) => l.trim());

    if (/^[|>][+-]?$/.test(value)) {
      const text = dedent(nested);
      data[key] = value.startsWith('>') ? text.replace(/(?<!\n)\n(?!\n)/g, ' ') : text;
    } else if (value === '' && content.length) {
      const items = content.map((l) => /^\s*-\s+(.*)$/.exec(l));
      data[key] = items.every(Boolean) ? items.map((m) => scalar(m[1])) : dedent(nested);
    } else if (value.startsWith('[') && value.endsWith(']')) {
      data[key] = value.slice(1, -1).split(',').map((s) => scalar(s.trim())).filter((s) => s !== '');
    } else {
      data[key] = content.length ? [value, ...content.map((l) => l.trim())].join(' ') : scalar(value);
    }
  }
  return data;
}

function scalar(raw) {
  if (/^".*"$/.test(raw)) {
    try {
      return JSON.parse(raw);
    } catch {
      return raw.slice(1, -1);
    }
  }
  if (/^'.*'$/.test(raw)) return raw.slice(1, -1).replace(/''/g, "'");
  if (raw === 'true' || raw === 'false') return raw === 'true';
  return raw;
}

function dedent(lines) {
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)[0].length));
  return lines.map((l) => l.slice(indent)).join('\n').trim();
}
