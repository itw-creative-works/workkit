// The case wrap: Node's `test` or `it` with a default `timeout` and a
// `t.waitFor` that stops at its settle (wait-for.js), in every call form Node
// takes, and the door's `test` and `it` built from it.

import { test as nodeTest, it as nodeIt } from 'node:test';
import { CASE_TIMEOUT } from './process.js';
import { before, after, beforeEach, afterEach } from './hook-order.js';
import { withSettledWaits } from './wait-for.js';

const isOptions = (value) => value !== null && typeof value === 'object';

// The arguments with `timeout: ms` in the options a case states none in: the
// options come first when the name does not, else second, made when absent.
const withTimeout = (args, ms) => {
  const at = typeof args[0] === 'function' || isOptions(args[0]) ? 0 : 1;
  const given = args[at];
  if (isOptions(given)) return given.timeout === undefined ? args.with(at, { ...given, timeout: ms }) : args;
  if (typeof given === 'function') return args.toSpliced(at, 0, { timeout: ms });
  if (given === undefined || given === null) return args.length > at ? args.with(at, { timeout: ms }) : [...args, { timeout: ms }];
  return args;
};

/**
 * Node's `word` (its `test` or `it`), where a case that states no `timeout`
 * gets `ms` and one that states its own keeps it, the case's `t.waitFor`
 * stopping at its settle (wait-for.js). Every property Node's word carries
 * (`.skip`, `.todo`, `.only`, `.mock` and the rest) is Node's own, its lazy
 * getters kept lazy.
 * @param {Function} word
 * @param {number} ms
 * @returns {Function}
 */
export const withCaseTimeout = (word, ms) => Object.defineProperties(
  (...args) => word(...withTimeout(args, ms).map((each) => withSettledWaits(each))),
  Object.getOwnPropertyDescriptors(word),
);

// Node's forms that mark a case and still run it; Node 22 has no `.expectFailure`.
const MARKS = ['only', 'todo', 'expectFailure'];
// One such form with the case's `t.waitFor` fixed and nothing else: no default `timeout`.
const marked = (form) => (...args) => form(...args.map((each) => withSettledWaits(each)));

// `word` carrying the door's hooks and marked forms in place of Node's, each descriptor else kept.
const withDoorForms = (word) => {
  const marks = MARKS.filter((key) => key in word).map((key) => [key, marked(word[key])]);
  const doors = { before, after, beforeEach, afterEach, ...Object.fromEntries(marks) };
  for (const [key, value] of Object.entries(doors)) {
    Object.defineProperty(word, key, { ...Object.getOwnPropertyDescriptor(word, key), value });
  }
  return word;
};

export const test = withDoorForms(withCaseTimeout(nodeTest, CASE_TIMEOUT));
export const it = withDoorForms(withCaseTimeout(nodeIt, CASE_TIMEOUT));
