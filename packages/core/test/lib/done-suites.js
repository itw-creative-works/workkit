// What the test runs of a repo have ended, green and red, on one code, so the next one goes on with what is not green yet:
// a head, then for each run its mark and one JSON line per runner call and per end, the last about a suite or a package
// standing. The kit starts the file and hands it over as WORKKIT_TEST_DONE; the runner (test/run.js) reads and adds to it.
// A head that names the repo's `root` makes it one several computers share (addRun).

import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { COVERED_VAR } from './share.js';
import { suiteName } from './suites.js';

// The variables that change by themselves from one run to the next, so they say nothing about what a run tests.
const BY_ITSELF = /^(?:npm_|CLAUDE|VSCODE|TERM|SSH_|NVM_|FNM_)|^(?:_|PWD|OLDPWD|INIT_CWD|SHLVL|COLUMNS|LINES|WINDOWID|SECURITYSESSIONID|GIT_EDITOR)$/;
// The kit's own that it sets for one run or one command. Every other WORKKIT_ name counts: a person sets it, and it may turn a test on.
const KIT_SET = new RegExp(`^WORKKIT_(?:${[
  'RUN', 'RUN_LOCK', 'SUPERVISED', 'WATCH_NAME', 'ROOT_RUN', 'ROOT_PACKAGE', 'NPM_PID', 'NPM_START',
  'COMMAND_LOG', 'COMMAND_MARKS', 'COMMAND_TERMINAL', 'COLOR', 'QUIET', 'SUITE_FILE_TIMEOUT',
  'TEST_AGAIN', 'TEST_CLOUD', 'TEST_COVERED', 'TEST_DONE', 'TEST_FOLDER', 'TEST_NO_MATCH', 'TEST_SKIPS', 'TEST_SUMMARY',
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

// A file's text; empty for one that cannot be read.
const textOf = (file) => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
};

// The lines of <text> as objects, one a killed run left half written dropped.
const linesOf = (text) => text.split('\n').flatMap((line) => {
  try {
    const said = JSON.parse(line);
    return typeof said === 'object' && said !== null ? [said] : [];
  } catch {
    return [];
  }
});

// A line that cannot be added costs the next run one suite or a time, never this run its end.
const add = (file, said) => {
  try {
    fs.appendFileSync(file, lineOf(said));
  } catch {
    // The file's folder went, or the disk is full.
  }
};

// A file's text as its head and the lines under it; a head of null for one that starts with none.
const wholeOf = (text) => {
  const [head, ...rest] = linesOf(text);
  return { head: typeof head?.id === 'string' && typeof head.tree === 'string' ? head : null, rest };
};
const readWhole = (file) => wholeOf(textOf(file));

// Whether the file under <head> is one other computers read too.
const isSharedBy = (head) => head.root !== undefined;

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

// The milliseconds from a moment to the last of <lines>.
const msFrom = (from, lines) => Math.max(from, ...lines.map((line) => line.at ?? 0)) - from;

// The milliseconds of one root run: its own (addMs), never those a suite's end tells of, else from its mark
// to the last line it left, since a run that was killed adds no time of its own.
const msOf = ([mark, ...lines]) => {
  const own = lines.filter((line) => line.call === undefined && line.ms !== undefined);
  return own.length > 0 ? own.reduce((sum, line) => sum + line.ms, 0) : msFrom(mark.run, lines);
};

// Whether a root run started the runner at most once for the kind <call>.
const isAlone = (call) => (run) => run.filter((line) => line.call === call && line.start !== undefined).length <= 1;

/**
 * The head of <file>: its id, the code and the seal it was started on, the repo's root where several
 * computers share it, the part its runs take, and the milliseconds of the runs since. Null for no file, or one with no head.
 * @param {string|undefined} file
 * @returns {{id: string, tree: string, seal: *, root: string|undefined, part: {index: number, of: number}|undefined, ms: number}|null}
 */
export const readHead = (file) => {
  const { head, rest } = readWhole(file);
  return head && {
    id: head.id, tree: head.tree, seal: head.seal, root: head.root, part: head.part, ms: runsOf(rest).reduce((sum, run) => sum + msOf(run), 0),
  };
};

/**
 * Starts <file> empty on one code, for a first run, whose mark it holds (markRun), under an id of
 * its own, so what an earlier run still adds counts for nothing in it. It throws when it cannot: an
 * older file left standing would leave out suites that were green on other code.
 * @param {string} file
 * @param {{tree: string, seal?: *, id?: string, root?: string, part?: {index: number, of: number, times: object|null}}} head
 *   plain JSON: the code's id and its seal; the `id` of another computer's file, for one that is to take this one in
 *   (addRun); the repo's `root` on this computer, which makes the file a shared one; and the `part` its runs take of
 *   the whole, the first one 1 (cut, lib/suite-times.js)
 * @returns {void}
 */
export const begin = (file, {
  tree, seal, id = randomUUID(), root, part,
}) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${lineOf({
    id, tree, seal, root, part,
  })}${lineOf(runMark())}`);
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

/**
 * Takes in what another computer's run left in its own file under <file>'s id: as a root run before the one under way that
 * took no time, which is then marked again. A text that is not added, on a full disk say, costs this run the time alone.
 * @param {string} file
 * @param {string} text the other file, whole
 * @returns {{green: number, red: number, skips: number, cases: number, packages: number, ms: number|null}|null} how many test files ended green,
 *   red and with skipped cases there, how many cases those last ones skipped, how many workspace packages ended red, and how long its tests
 *   took, null where an end that is not red told no time, as an older runner's; null, and <file> as it was, for a text under another id or with no end in it
 */
export const addRun = (file, text) => {
  const { head } = readWhole(file);
  const there = wholeOf(text);
  if (head === null || there.head?.id !== head.id) return null;
  // Its marks and its own time stay out: one mark here holds the whole of it.
  const lines = there.rest.filter((line) => line.call !== undefined);
  const ends = lines.filter((line) => line.end !== undefined);
  if (ends.length === 0) return null;
  try {
    fs.appendFileSync(file, [runMark(), ...lines, { ms: 0 }, runMark()].map(lineOf).join(''));
  } catch {
    return null;
  }
  const last = [...new Map(ends.map((line) => [`${line.call} ${line.kind} ${line.name}`, line])).values()];
  const ended = (end, kind = 'suite') => last.filter((line) => line.kind === kind && line.end === end);
  const skips = ended('skips');
  return {
    green: ended('green').length, red: ended('red').length, skips: skips.length, cases: skips.reduce((sum, { cases = [] }) => sum + cases.length, 0),
    packages: ended('red', 'package').length,
    // From its first runner call, not its mark: that one comes before an install no run here has.
    ms: ends.some((line) => line.end !== 'red' && line.ms === undefined) ? null : msFrom(lines[0].at, lines),
  };
};

// The absolute folder <dir> under one name, whatever link led to it; as given for one that is not there.
const realOf = (dir) => {
  try {
    return fs.realpathSync.native(dir);
  } catch {
    return dir;
  }
};

// The start of each name in <root> as the repo's root <top> has it: its folder with a `/`, empty for the root itself.
const relativeTo = (top, root) => {
  const rel = suiteName(realOf(top), realOf(root));
  return rel === '' ? '' : `${rel}/`;
};

// What tells a runner call from any other under <head>. In a shared file only its start folder from the repo's root and its
// filter do, since the environment and the Node version are each computer's own.
const callOf = (head, root, filter) => hashOf(isSharedBy(head)
  ? [head.id, path.relative(realOf(head.root), realOf(root)).split(path.sep), filter]
  : [head.id, root, filter, process.version, envMark(process.env)]);

// What an earlier run left that lets a later one run less of a suite: a green end, and in a shared file the names of the cases it skipped.
const savesWork = (line) => line.end === 'green' || line.cases !== undefined;

// A run handed no file, or one with no head: nothing is left out and nothing noted.
const NONE = {
  part: null, isInPart: false, isShared: false, isGreen: () => false, casesOf: () => null, ranIn: () => ({}), msIn: () => ({}), note: () => false,
};

/**
 * Whether the root run under way may have left out, for its first runner call of a kind, what was never green for it: a
 * second call of that kind came after it, and until then nothing told that the script makes two alike.
 * @param {string} file
 * @returns {boolean} true only where the first call had such a line of an earlier run to go by (doneSuites, savesWork)
 */
export const calledAlike = (file) => {
  const runs = runsOf(readWhole(file).rest);
  const now = runs.pop() ?? [];
  const calls = new Set(now.filter((line) => line.start !== undefined).map((line) => line.call));
  return [...calls].some((call) => !isAlone(call)(now) && runs.every(isAlone(call))
    && runs.flat().some((line) => line.call === call && savesWork(line)));
};

/**
 * What the root runs before this one left in <file> for one runner call. A line counts only for a call of its kind (callOf):
 * the same start folder, filter, environment and Node version, under the head it was written for. A script may make two
 * calls alike, with something switched between them that nobody here can see, and one of them may not start at all in
 * some run. So once any root run in the file, this one too, has started two of a kind, nothing is left out for that kind.
 * @param {string|undefined} file
 * @param {{root: string, filter: string|null}} call the start folder, and the filter text if any
 * @returns {{part: {index: number, of: number, times: object|null, first: number}|null, isInPart: boolean, isShared: boolean,
 *   isGreen: (kind: string, name: string) => boolean, casesOf: (name: string) => string[]|null, ranIn: (dir: string) => Object<string, number>,
 *   msIn: (dir: string) => Object<string, number>, note: (kind: string, name: string, end: string, told?: {cases?: string[], ran?: number, ms?: number}) => boolean}}
 */
export const doneSuites = (file, { root, filter }) => {
  const held = file ? readWhole(file).head : null;
  if (held === null) return NONE;
  const isShared = isSharedBy(held);
  const call = callOf(held, root, filter);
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
  // A shared file's times are named from the repo's root, and a call's own suites from its start folder. A script may start the
  // runner in many folders, and each call cuts its own suites alone: so it begins as many parts on as names stand before its own.
  const partHere = ({ times, ...part }) => {
    const from = relativeTo(held.root, root);
    const all = Object.entries(times ?? {});
    const own = all.filter(([name]) => name.startsWith(from)).map(([name, ms]) => [name.slice(from.length), ms]);
    return { ...part, first: Math.max(0, all.findIndex(([name]) => name.startsWith(from))), times: own.length > 0 ? Object.fromEntries(own) : null };
  };
  const keyOf = (kind, name) => `${kind} ${name}`;
  const endsOf = (asked) => (runs.every(isAlone(asked)) ? runs.slice(0, -1).flat().filter((line) => line.call === asked && line.end !== undefined) : []);
  const before = new Map(endsOf(call).map((line) => [keyOf(line.kind, line.name), line]));
  const endBefore = (kind, name) => before.get(keyOf(kind, name))?.end;
  // What the ends of <dir>, this start folder or a package's, told before under <key>, by name, the last that told it standing.
  const toldIn = (key) => (dir) => Object.fromEntries(endsOf(callOf(held, dir, filter)).filter((line) => line[key] !== undefined).map((line) => [line.name, line[key]]));
  return {
    // What the call takes of the whole, null for all of it: a package a root run starts belongs to one part whole.
    part: process.env[COVERED_VAR] === undefined && held.part ? partHere(held.part) : null,
    // Whether the run takes a part, the one a package's root run takes included.
    isInPart: held.part !== undefined,
    isShared,
    // Whether a `suite` or `package` ended `green` before.
    isGreen: (kind, name) => endBefore(kind, name) === 'green',
    // The full names of the cases a suite skipped before, where those alone may run now, else null.
    casesOf: (name) => before.get(keyOf('suite', name))?.cases ?? null,
    // How many cases of each suite ran before, in a shared file alone.
    ranIn: toldIn('ran'),
    // How long each suite and package takes whole, of those that told it before.
    msIn: toldIn('ms'),
    // The end of one now, `green`, `red`, or `skips`, which runs again so the skip is named, with the full names of
    // the <cases> it skipped, how many <ran> and the <ms> it takes whole, if known; true when it was red before and is not now.
    note: (kind, name, end, { cases, ran, ms } = {}) => {
      add(file, {
        call, kind, name, end, ms, ...(isShared ? { ran, cases: end === 'skips' ? cases : undefined } : {}), at: Date.now(),
      });
      return end !== 'red' && endBefore(kind, name) === 'red';
    },
  };
};
