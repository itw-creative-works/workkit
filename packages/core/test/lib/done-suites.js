// What a repo's full runs have ended, green and red, on one code, so the run after
// a red one goes on with what is not green yet: a head, then for each run its mark and one JSON
// line per runner call and per end, the last one about a suite or a package standing. The kit's
// workflow/script-shell.js starts the file, marks each run and hands it over as WORKKIT_TEST_DONE;
// the runner (test/run.js) reads and adds to it. Only Node's own modules, since the script shell loads it alone.

import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

// The variables that change by themselves from one run to the next, so they say nothing about what a run tests.
const BY_ITSELF = /^(?:npm_|CLAUDE|VSCODE|TERM|SSH_|NVM_|FNM_)|^(?:_|PWD|OLDPWD|INIT_CWD|SHLVL|COLUMNS|LINES|WINDOWID|SECURITYSESSIONID|GIT_EDITOR)$/;
// The kit's own that it sets for one run or one command. Every other WORKKIT_ name counts: a person sets it, and it may turn a test on.
const KIT_SET = new RegExp(`^WORKKIT_(?:${[
  'RUN', 'RUN_LOCK', 'SUPERVISED', 'WATCH_NAME', 'ROOT_RUN', 'ROOT_PACKAGE', 'NPM_PID', 'NPM_START',
  'COMMAND_LOG', 'COMMAND_MARKS', 'COMMAND_TERMINAL', 'COLOR', 'QUIET', 'SUITE_FILE_TIMEOUT',
  'TEST_AGAIN', 'TEST_COVERED', 'TEST_DONE', 'TEST_FOLDER', 'TEST_NO_MATCH', 'TEST_SKIPS', 'TEST_SUMMARY',
].join('|')})$`);
// PATH by its name, which Windows spells `Path`; the folders npm puts in front of it, and the one fnm makes for each shell.
const PATH_NAME = /^path$/i;
const NPM_FOLDER = /[/\\](?:node_modules[/\\]\.bin|node-gyp-bin)[/\\]?$/;
const SHELL_FOLDER = /[/\\]fnm_multishells[/\\]/;

// A PATH's folders less those that change by themselves.
const ownPath = (value) => {
  const folders = value.split(path.delimiter);
  const first = folders.findIndex((folder) => !NPM_FOLDER.test(folder));
  return folders.slice(first === -1 ? folders.length : first).filter((folder) => !SHELL_FOLDER.test(folder));
};

const hashOf = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/**
 * One hash of an environment, less the variables that change by themselves and those the kit sets
 * for a run, so two runs under the same one read the same and no value is ever written.
 * @param {object} env
 * @returns {string}
 */
export const envMark = (env) => hashOf(Object.entries(env)
  .filter(([name]) => !BY_ITSELF.test(name) && !KIT_SET.test(name))
  .map(([name, value]) => [name, PATH_NAME.test(name) ? ownPath(value) : value])
  .sort());

// A line of its own even after one a killed run left half written: an empty line says nothing.
const lineOf = (said) => `\n${JSON.stringify(said)}\n`;

// The file's lines as objects; none for a file that cannot be read, and one a killed run left half written dropped.
const linesOf = (file) => {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  return text.split('\n').flatMap((line) => {
    try {
      const said = JSON.parse(line);
      return typeof said === 'object' && said !== null ? [said] : [];
    } catch {
      return [];
    }
  });
};

// A line that cannot be added costs the next run one suite or a time, never this run its end.
const add = (file, said) => {
  try {
    fs.appendFileSync(file, lineOf(said));
  } catch {
    // The file's folder went, or the disk is full.
  }
};

// The file as its head and the lines under it; a head of null for no file, or one that starts with none.
const readWhole = (file) => {
  const [head, ...rest] = linesOf(file);
  return { head: typeof head?.id === 'string' && typeof head.tree === 'string' ? head : null, rest };
};

// The line a root run's part of the file starts with, its time.
const runMark = () => ({ run: Date.now() });
const isRunMark = (line) => line.run !== undefined;

// The file's lines by root run, each run's mark first, the run under way last.
const runsOf = (lines) => {
  const runs = [];
  for (const line of lines) {
    if (isRunMark(line)) runs.push([line]);
    else runs.at(-1)?.push(line);
  }
  return runs;
};

// The milliseconds of one root run: its own (addMs), else from its mark to the last line it left,
// since a run that was killed adds no time of its own.
const msOf = ([mark, ...lines]) => {
  const own = lines.filter((line) => line.ms !== undefined);
  if (own.length > 0) return own.reduce((sum, line) => sum + line.ms, 0);
  return Math.max(mark.run, ...lines.map((line) => line.at ?? 0)) - mark.run;
};

// Whether a root run started the runner at most once for the kind <call>.
const isAlone = (call) => (run) => run.filter((line) => line.call === call && line.start !== undefined).length <= 1;

/**
 * The head of <file>: the code and the seal it was started on, and the
 * milliseconds of the runs since. Null for no file, or one with no head.
 * @param {string} file
 * @returns {{tree: string, seal: *, ms: number}|null}
 */
export const readHead = (file) => {
  const { head, rest } = readWhole(file);
  return head && { tree: head.tree, seal: head.seal, ms: runsOf(rest).reduce((sum, run) => sum + msOf(run), 0) };
};

/**
 * Starts <file> empty on one code, for a first root run, whose mark it holds (markRun), under an id of
 * its own, so what an earlier run still adds counts for nothing in it. It throws when it cannot: an
 * older file left standing would leave out suites that were green on other code.
 * @param {string} file
 * @param {{tree: string, seal: *}} head the code's id and its seal, plain JSON
 * @returns {void}
 */
export const begin = (file, { tree, seal }) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${lineOf({ id: randomUUID(), tree, seal })}${lineOf(runMark())}`);
};

/**
 * Marks the start of one more root run in <file>, so its runner calls take only what earlier runs
 * left (doneSuites). It throws when it cannot.
 * @param {string} file
 * @returns {void}
 */
export const markRun = (file) => fs.appendFileSync(file, lineOf(runMark()));

/**
 * Adds the time of the root run under way to <file>.
 * @param {string} file
 * @param {number} ms
 * @returns {void}
 */
export const addMs = (file, ms) => add(file, { ms });

// A run handed no file, or one with no head: nothing is left out and nothing noted.
const NONE = { isGreen: () => false, note: () => false };

/**
 * Whether the root run under way may have left out, for its first runner call of a kind, what was never green for it: a
 * second call of that kind came after it, and until then nothing told that the script makes two alike.
 * @param {string} file
 * @returns {boolean} true only where the first call had a green line of an earlier run to go by (doneSuites)
 */
export const calledAlike = (file) => {
  const runs = runsOf(readWhole(file).rest);
  const now = runs.pop() ?? [];
  const calls = new Set(now.filter((line) => line.start !== undefined).map((line) => line.call));
  return [...calls].some((call) => !isAlone(call)(now) && runs.every(isAlone(call))
    && runs.flat().some((line) => line.call === call && line.end === 'green'));
};

/**
 * What the root runs before this one left in <file> for one runner call. A line counts only for a call of its kind: the
 * same start folder, filter, environment and Node version, under the head it was written for. A script may make two
 * calls alike, with something switched between them that nobody here can see, and one of them may not start at all in
 * some run. So once any root run in the file, this one too, has started two of a kind, nothing is left out for that kind.
 * @param {string|undefined} file
 * @param {{root: string, filter: string|null}} call the start folder, and the filter text if any
 * @returns {{isGreen: (kind: string, name: string) => boolean, note: (kind: string, name: string, end: string) => boolean}}
 *   whether a `suite` or `package` ended `green` before, and the note of its end now (`green`, `red`, or
 *   `skips`, which runs again so the skip is named), true when it was red before and is not now
 */
export const doneSuites = (file, { root, filter }) => {
  const held = file ? readWhole(file).head : null;
  if (held === null) return NONE;
  const call = hashOf([held.id, root, filter, process.version, envMark(process.env)]);
  const start = randomUUID();
  // Its own start first, then the read: of two calls at one moment, at least one sees both.
  add(file, { call, start, at: Date.now() });
  const lines = readWhole(file).rest;
  if (!lines.some((line) => line.start === start)) {
    // It did not land, on a full disk say, so no other call can tell of this one: the file ends.
    fs.rmSync(file, { force: true });
    return NONE;
  }
  const runs = runsOf(lines);
  const keyOf = (kind, name) => `${kind} ${name}`;
  const ends = runs.every(isAlone(call)) ? runs.slice(0, -1).flat().filter((line) => line.call === call && line.end !== undefined) : [];
  const before = new Map(ends.map((line) => [keyOf(line.kind, line.name), line.end]));
  return {
    isGreen: (kind, name) => before.get(keyOf(kind, name)) === 'green',
    note: (kind, name, end) => {
      add(file, { call, kind, name, end, at: Date.now() });
      return end !== 'red' && before.get(keyOf(kind, name)) === 'red';
    },
  };
};
