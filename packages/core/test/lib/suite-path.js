// How a suite path someone wrote (a command-line argument) is read, for the
// runner (test/run.js): a suite file, a folder naming every suite under it, or
// a pattern. The door does not re-export it.

import path from 'node:path';
import { suiteName } from './suites.js';

// The runner's two flags: readFlag builds the lines a missing value or a
// second flag stops the run with, and a pool that is no whole number has its own.
const FILTER_FLAG = '--filter';
const POOL_FLAG = '--pool';
const needsLine = (flag, what) => `${flag} needs a ${what}`;
const poolNotWhole = (value) => `${POOL_FLAG} must be a whole number, 1 or more, got ${value}`;

// A character that makes a part of a path a pattern, in a suite path and in a package.json's (the kit's workflow/lib/seal.js).
export const PATTERN_CHAR = /[*?[{]/;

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
 * The `--pool=<n>` flag read out of an argument list (readFlag): the most
 * suites, or packages at a workspace root, the run has going at once, decimal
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
export const inStart = (root, written) => {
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
 * The suites one path names: the suite file itself, or every suite of <suites>
 * under the folder it names. <suites> is the run's walk, so a folder's suites
 * follow its rule; none when the path names neither.
 * @param {string[]} suites the suites found, absolute paths
 * @param {string} at the absolute path
 * @returns {string[]} absolute paths, in <suites>' order
 */
export const suitesAt = (suites, at) => {
  if (suites.includes(at)) return [at];
  const inside = at.endsWith(path.sep) ? at : `${at}${path.sep}`;
  return suites.filter((suite) => suite.startsWith(inside));
};

/**
 * A written path read as a pattern over the suites' printed names. Its folder
 * is its fixed part, the parts before the first one with a pattern character.
 * @param {string} root the folder the runner starts in
 * @param {string} written the path as typed
 * @returns {{folder: string, matches: (suite: string) => boolean}|null}
 *   the folder and the suites it is asked of absolute; null when it holds no
 *   pattern character or resolves outside the start folder
 */
export const patternOf = (root, written) => {
  const at = inStart(root, written);
  if (at === null) return null;
  const pattern = suiteName(root, at);
  const parts = pattern.split('/');
  const first = parts.findIndex((part) => PATTERN_CHAR.test(part));
  if (first === -1) return null;
  return {
    folder: path.join(root, ...parts.slice(0, first)),
    matches: (suite) => path.posix.matchesGlob(suiteName(root, suite), pattern),
  };
};

/**
 * The paths a run's suites come from: a path another path or a pattern's suite
 * sits inside steps aside, so only the inner one's suites run, at any depth and
 * in any order. Asked once every argument has named a suite.
 * @param {string[]} plain the paths typed, absolute
 * @param {string[]} matched the suites the patterns matched, absolute, which never step aside
 * @returns {string[]} the paths of <plain> kept, in their order
 */
export const narrowedPaths = (plain, matched) => {
  const named = [...plain, ...matched];
  return plain.filter((outer) => !named.some((inner) => inner !== outer && isWithin(outer, inner)));
};

/**
 * The line an argument that names no suite stops the run with.
 * @param {string} written the argument as typed
 * @returns {string}
 */
export const unmatchedLine = (written) => `No suite matches ${written}`;
