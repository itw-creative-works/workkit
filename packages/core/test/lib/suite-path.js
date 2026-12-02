// How a suite path someone wrote (a command-line argument) is read, for the
// runner (test/run.js) and `workkit convert`
// (test/convert.js): a suite file, or a folder naming every suite under it.
// The door does not re-export it.

import path from 'node:path';

// The runner's three flags: readFlag builds the lines a missing value or a
// second flag stops the run with, and a pool that is no whole number has its own.
const FILTER_FLAG = '--filter';
const POOL_FLAG = '--pool';
const ALONE_FLAG = '--alone';
const MEMBER_NAME = 'member name';
const needsLine = (flag, what) => `${flag} needs a ${what}`;
const poolNotWhole = (value) => `${POOL_FLAG} must be a whole number, 1 or more, got ${value}`;

/**
 * The absolute path a written suite path names from the start folder, a `\`
 * in it read as `/` on every platform.
 * @param {string} root the folder the runner starts in
 * @param {string} written the path as typed
 * @returns {string}
 */
const fromStart = (root, written) => path.resolve(root, written.replaceAll('\\', '/'));

/**
 * The suite paths an argument list writes: every argument but `--`.
 * @param {string[]} args the arguments as passed
 * @returns {string[]}
 */
export const writtenPaths = (args) => args.filter((arg) => arg !== '--');

/**
 * One `<flag>=<text>` flag read out of an argument list, so it is no path:
 * <flag> alone or with `=` reads the text after the `=`, given once anywhere.
 * Any other `--` argument stays in `rest`, for the caller's next read.
 * @param {string[]} args the arguments as passed
 * @param {string} flag the flag, e.g. `--filter`
 * @param {string} what what its value is, for the line an empty one stops the run with
 * @returns {{value: string|null, rest: string[], error: string|null}}
 *   the text (null with no flag), the other arguments, and the line a misuse stops the run with
 */
export const readFlag = (args, flag, what) => {
  const isFlag = (arg) => arg === flag || arg.startsWith(`${flag}=`);
  const given = args.filter(isFlag);
  const rest = args.filter((arg) => !isFlag(arg));
  if (given.length === 0) return { value: null, rest, error: null };
  if (given.length > 1) return { value: null, rest, error: `${flag} is given once` };
  const text = given[0].slice(flag.length + 1);
  return { value: text || null, rest, error: text ? null : needsLine(flag, what) };
};

/**
 * The `--filter=<text>` flag read out of an argument list (readFlag).
 * @param {string[]} args the arguments as passed
 * @returns {{filter: string|null, rest: string[], error: string|null}}
 *   the text (null with no flag), the other arguments, and the line a misuse stops the run with
 */
export const readFilter = (args) => {
  const { value, rest, error } = readFlag(args, FILTER_FLAG, 'text');
  return { filter: value, rest, error };
};

/**
 * The `--pool=<n>` flag read out of an argument list (readFlag): how many
 * suites, or members at a workspace root, the run starts at once, decimal
 * digits alone whose value is 1 or more.
 * @param {string[]} args the arguments as passed
 * @returns {{pool: number|null, rest: string[], error: string|null}}
 *   the width (null with no flag), the other arguments, and the line a misuse stops the run with
 */
export const readPool = (args) => {
  const { value, rest, error } = readFlag(args, POOL_FLAG, 'number');
  if (value === null) return { pool: null, rest, error };
  const pool = /^\d+$/.test(value) ? Number(value) : 0;
  return pool >= 1 ? { pool, rest, error: null } : { pool: null, rest, error: poolNotWhole(value) };
};

/**
 * The `--alone=<names>` flag read out of an argument list (readFlag): the
 * members that run one at a time after the pool, its text split at each comma.
 * An empty name between commas is the same misuse as an empty list.
 * @param {string[]} args the arguments as passed
 * @returns {{alone: string[]|null, rest: string[], error: string|null}}
 *   the names (null with no flag), the other arguments, and the line a misuse stops the run with
 */
export const readAlone = (args) => {
  const { value, rest, error } = readFlag(args, ALONE_FLAG, MEMBER_NAME);
  if (value === null) return { alone: null, rest, error };
  const names = value.split(',');
  return names.includes('') ? { alone: null, rest, error: needsLine(ALONE_FLAG, MEMBER_NAME) } : { alone: names, rest, error: null };
};

/**
 * Whether an absolute path is <folder> or sits under it: the start folder.
 * @param {string} folder an absolute path
 * @param {string} at an absolute path
 * @returns {boolean}
 */
const isWithin = (folder, at) => {
  const rel = path.relative(folder, at);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
};

/**
 * The absolute path a written path names inside the start folder, or null when
 * it resolves outside it.
 * @param {string} root the folder the runner starts in
 * @param {string} written the path as typed
 * @returns {string|null}
 */
const inStart = (root, written) => {
  const at = fromStart(root, written);
  return isWithin(root, at) ? at : null;
};

/**
 * The absolute paths written paths name inside the start folder, in their
 * order; one resolving outside it is left out.
 * @param {string} root the folder the runner starts in
 * @param {string[]} written the paths as typed
 * @returns {string[]}
 */
export const namedPaths = (root, written) => written.map((each) => inStart(root, each)).filter((at) => at !== null);

/**
 * The suites one written path names: the suite file itself, or every suite of
 * <suites> under the folder it names. <suites> is the run's walk, so a
 * folder's suites follow its rule; none when the path names neither, or
 * resolves outside the start folder.
 * @param {string} root the folder the runner starts in
 * @param {string[]} suites the suites found, absolute paths
 * @param {string} written the path as typed
 * @returns {string[]} absolute paths, in <suites>' order
 */
const suitesOf = (root, suites, written) => {
  const at = inStart(root, written);
  if (at === null) return [];
  if (suites.includes(at)) return [at];
  const inside = at.endsWith(path.sep) ? at : `${at}${path.sep}`;
  return suites.filter((suite) => suite.startsWith(inside));
};

/**
 * The suites written paths name from the start folder: absolute, each once, sorted.
 * @param {string} root the folder the runner starts in
 * @param {string[]} suites the suites found, absolute paths
 * @param {string[]} written the paths as typed
 * @returns {string[]}
 */
export const namedSuites = (root, suites, written) => [...new Set(written.flatMap((each) => suitesOf(root, suites, each)))].sort();

/**
 * The written paths a run's suites come from: a path another written path sits
 * inside steps aside, so only the inner path's suites run, at any depth and in
 * any order. Asked after `unmatchedLine`, which judges each path as typed.
 * @param {string} root the folder the runner starts in
 * @param {string[]} written the paths as typed
 * @returns {string[]} the paths kept, as typed, in their order
 */
export const narrowedPaths = (root, written) => {
  const named = written.map((each) => inStart(root, each));
  const holdsAnother = (outer) => named.some((inner) => inner !== null && inner !== outer && isWithin(outer, inner));
  return written.filter((each, at) => named[at] === null || !holdsAnother(named[at]));
};

/**
 * The error line for the first written path that names none of <suites>, the
 * path as typed; null when each names one.
 * @param {string} root the folder the runner starts in
 * @param {string[]} suites the suites found, absolute paths
 * @param {string[]} written the paths as typed
 * @returns {string|null}
 */
export const unmatchedLine = (root, suites, written) => {
  const missing = written.find((each) => suitesOf(root, suites, each).length === 0);
  return missing === undefined ? null : `No suite matches ${missing}`;
};
