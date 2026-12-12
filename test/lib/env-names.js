/**
 * The environment names a file reads or sets, by its kind, for test/scripts/env-names.test.js. Matched by pattern, it misses a name computed at
 * run time or read off an env under another name; a lowercase key, destructured name, `msOf` name or member (`process.env.<name>` is seen); a
 * destructure holding a nested brace; `msOf` whose first argument holds a comma or a call inside a call; a key on its own line of an env object
 * or YAML flow map, unless an env is spread on that line; and a `run:` step's read of a name another step of the same file assigns.
 */

const path = require('path');
const { runLines } = require('./workflow-yaml');

// A name in a read the reader sees whole: `process.env.<any>`, else one that starts with a capital.
const ANY = String.raw`[A-Za-z_][A-Za-z0-9_]*`;
const CAP = String.raw`[A-Z][A-Za-z0-9_]*`;

// `process.env.<name>` and `process.env['<name>']`.
const PROCESS_ENV = new RegExp(String.raw`\bprocess\.env(?:\?\.|\.)(${ANY})|\bprocess\.env\[\s*['"\x60](${ANY})['"\x60]\s*\]`, 'g');

// `<env>.<name>`, `<env>?.<name>`, `<env>['<name>']` where <env> is `env` or ends in `Env`.
const ENV_OBJECT = new RegExp(String.raw`\b(?:env|[A-Za-z_$][\w$]*Env)(?:\?\.|\.)(${CAP})\b|\b(?:env|[A-Za-z_$][\w$]*Env)\[\s*['"\x60](${ANY})['"\x60]\s*\]`, 'g');

// The hooks module's `$.env.get('<name>')`.
const ENV_GET = new RegExp(String.raw`\.env\.get\(\s*['"\x60](${ANY})['"\x60]`, 'g');

// A line that spreads an env (`...process.env`, `...env`, `...<name>Env(...)`) or opens `env: {`.
const ENV_LINE = /\.\.\.\s*(?:[\w$]+\.)*(?:env|[\w$]*Env)\b|\benv\s*:\s*\{/;

// A key on such a line: after `{`, `,` or the line's start, bare or whole in quotes.
const KEY = new RegExp(String.raw`(?:^|[{,])\s*(?:(${CAP})|'(${CAP})'|"(${CAP})")\s*:(?!:)`, 'g');

// `'<name>' in <env>`.
const IN_ENV = new RegExp(String.raw`['"\x60](${ANY})['"\x60]\s+in\s+(?:[\w$]+\.)*(?:env|[\w$]*Env)\b`, 'g');

// `msOf(<env>, '<name>'`, the one reader of a millisecond variable; its arguments may sit on lines of their own,
// the first a call or not, and a call with one argument ends at its own `)`.
const MS_OF = new RegExp(String.raw`\bmsOf\((?:[^,();]|\([^()]*\))+,\s*['"\x60](${CAP})['"\x60]`, 'dg');

// A destructure from an env, `{ <name>, '<name>': own = '' } = process.env ?? {}`, on one line or several, comments
// between its names passed over; never from a call or an env's own member.
const DESTRUCTURE = /\{([^{}]*)\}\s*=\s*(?:[\w$]+\.)*(?:env|[\w$]*Env)\b(?!\s*(?:[.([]|\?[^?]))/dg;
const DESTRUCTURED = new RegExp(String.raw`(?:^|,)(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*['"]?(${CAP})`, 'dg');

// A step's or job's `env:` block opener, its keys on the lines indented below it; and its one-line map.
const YAML_ENV = /^(\s*(?:-\s+)?)env:\s*(?:#.*)?$/;
const YAML_ENV_MAP = /^\s*(?:-\s+)?env:\s*(\{.*\})/;
const YAML_KEY = new RegExp(String.raw`^(\s*)(${ANY})\s*:`);
const YAML_ASSIGN = new RegExp(String.raw`(?:^|[\s"'])(${ANY})=`, 'g');

const CS_READ = /GetEnvironmentVariable\(\s*"([^"]+)"/g;
const EXP_READ = new RegExp(String.raw`\benv\((${ANY})\)`, 'g');

// A shell read (`$X`, `${X}`, `${X:-}`) and the ways a shell file gives a name its own value.
const SHELL_READ = /\$\{?([A-Z][A-Z0-9_]*)/g;
const SHELL_ASSIGN = new RegExp(String.raw`(?:^|[\s;&|(\x60])(?:(?:export|local|readonly|declare)\s+(?:-\w+\s+)*)?(${ANY})\+?=`, 'gm');
const SHELL_FOR = new RegExp(String.raw`\bfor\s+(${ANY})\s+in\b`, 'g');
const SHELL_READS_INTO = /\bread\s+(?:-\w+\s+)*([A-Za-z_][\w ]*)/g;

const JS_EXT = new Set(['.js', '.cjs', '.mjs', '.ts', '.cts', '.mts', '.jsx', '.tsx']);
const YAML_EXT = new Set(['.yml', '.yaml']);

/** Each capture of <re> over <text>, the first group that matched. */
const capturesOf = (re, text) => [...text.matchAll(re)].map((m) => m.slice(1).find((group) => group !== undefined));

/** The kind of reader <file> takes, from its path and, with no extension, its `#!` line. */
const kindOf = (text, file) => {
  const ext = path.extname(file);
  if (JS_EXT.has(ext)) return 'js';
  if (YAML_EXT.has(ext)) return file.startsWith('.github/') || file.startsWith('workflow/templates/') ? 'yaml' : null;
  if (ext === '.cs') return 'cs';
  if (ext === '.exp') return 'exp';
  if (ext === '.sh') return 'shell';
  if (ext !== '') return null;
  const bang = text.startsWith('#!') ? text.slice(0, text.indexOf('\n') >>> 0) : '';
  if (/\bnode\b/.test(bang)) return 'js';
  if (/\b(?:ba|z|da)?sh\b/.test(bang)) return 'shell';
  return null;
};

/** The names one JS or TS line reads or sets. */
const jsLine = (line) => {
  const names = [PROCESS_ENV, ENV_OBJECT, ENV_GET, IN_ENV].flatMap((re) => capturesOf(re, line));
  return ENV_LINE.test(line) ? [...names, ...capturesOf(KEY, line)] : names;
};

/** The names a JS or TS file reads in a form that may span lines, each with the 1-based line it sits on. */
const jsSpanning = (text) => {
  const at = [...text.matchAll(MS_OF)].map((m) => [m.indices[1][0], m[1]]);
  for (const from of text.matchAll(DESTRUCTURE)) {
    for (const m of from[1].matchAll(DESTRUCTURED)) at.push([from.indices[1][0] + m.indices[1][0], m[1]]);
  }
  return at.map(([index, name]) => ({ line: text.slice(0, index).split('\n').length, name }));
};

/** The names a YAML file's `env:` blocks and `$GITHUB_ENV` lines set, and its `run:` shells read, each with its 1-based line. */
const yamlNames = (text, lines) => {
  const runs = runLines(text);
  const own = shellOwnNames(runs.map((run) => run.text).join('\n'));
  const found = runs.flatMap((run) => capturesOf(SHELL_READ, run.text)
    .filter((name) => !own.has(name))
    .map((name) => ({ line: run.line, name })));
  let block = null;
  lines.forEach((line, i) => {
    if (block !== null && line.trim() !== '' && !line.trim().startsWith('#')) {
      const key = line.match(YAML_KEY);
      if (key && key[1].length > block) found.push({ line: i + 1, name: key[2] });
      else block = null;
    }
    const opener = line.match(YAML_ENV);
    if (opener) block = opener[1].length;
    const map = line.match(YAML_ENV_MAP);
    if (map) for (const name of capturesOf(KEY, map[1])) found.push({ line: i + 1, name });
    if (line.includes('GITHUB_ENV') && line.includes('>>')) {
      for (const name of capturesOf(YAML_ASSIGN, line)) found.push({ line: i + 1, name });
    }
  });
  return found;
};

/** The names a shell file's text gives a value of its own: an assignment, a `for`, a `read`. */
const shellOwnNames = (text) => {
  const own = new Set([...capturesOf(SHELL_ASSIGN, text), ...capturesOf(SHELL_FOR, text)]);
  for (const words of capturesOf(SHELL_READS_INTO, text)) words.split(/\s+/).forEach((word) => own.add(word));
  return own;
};

/** The names a shell file reads that it never assigns itself, each with its 1-based line. */
const shellNames = (text, lines) => {
  const own = shellOwnNames(text);
  return lines.flatMap((line, i) => capturesOf(SHELL_READ, line)
    .filter((name) => !own.has(name))
    .map((name) => ({ line: i + 1, name })));
};

/** One line reader per kind that reads line by line. */
const LINE_READERS = {
  js: jsLine,
  cs: (line) => capturesOf(CS_READ, line),
  exp: (line) => capturesOf(EXP_READ, line),
};

/**
 * The environment names <text> reads or sets, as a file at <file> is read.
 * @param {string} text - the file's text
 * @param {string} file - its path from the kit root, with `/`; its extension (or `#!` line) picks the reader
 * @returns {{line: number, name: string}[]} each name once per line, in line order; none for a kind it does not read
 */
const envNamesIn = (text, file) => {
  const kind = kindOf(text, file);
  if (kind === null) return [];
  const lines = text.split('\n');
  let found;
  if (kind === 'yaml') found = yamlNames(text, lines);
  else if (kind === 'shell') found = shellNames(text, lines);
  else found = lines.flatMap((line, i) => LINE_READERS[kind](line).map((name) => ({ line: i + 1, name })));
  if (kind === 'js') found.push(...jsSpanning(text));
  found.sort((a, b) => a.line - b.line);
  const seen = new Set();
  return found.filter(({ line, name }) => {
    const key = `${line} ${name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

// A shell file's `. "<path>"` or `source <path>` line, a leading `$VAR/` dropped from the path.
const SOURCE_LINE = /^\s*(?:\.|source)\s+"?(?:\$\{?\w+\}?\/)?([^"\s$]+)"?/gm;

/**
 * The names a sourced shell file reads as its sourcer's locals: those each shell file that
 * sources it assigns, so a body like workflow/githooks/hook.sh reads its hook's KIT_DIR.
 * @param {{file: string, text: string}[]} files - the tree's files, each path from the kit root with `/`
 * @returns {Map<string, Set<string>>} each sourced file's path to the names its sourcers assign
 */
const sourcersOwn = (files) => {
  const own = new Map();
  for (const { file, text } of files) {
    if (kindOf(text, file) !== 'shell') continue;
    for (const [, target] of text.matchAll(SOURCE_LINE)) {
      const sourced = files.find((other) => other.file === target || other.file.endsWith(`/${target}`));
      if (!sourced) continue;
      const names = own.get(sourced.file) || new Set();
      shellOwnNames(text).forEach((name) => names.add(name));
      own.set(sourced.file, names);
    }
  }
  return own;
};

module.exports = { envNamesIn, sourcersOwn };
