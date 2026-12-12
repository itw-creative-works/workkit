// The case timeout's wrap: Node's `test` or `it` with a default `timeout`, in
// every call form Node takes, and the door's `test` and `it` built from it.

import { test as nodeTest, it as nodeIt } from 'node:test';
import { CASE_TIMEOUT } from './process.js';
import { before, after } from './hook-order.js';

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
 * gets `ms`; one that states its own keeps it. Every property Node's word
 * carries (`.skip`, `.todo`, `.only`, `.mock` and the rest) is Node's own,
 * its lazy getters kept lazy.
 * @param {Function} word
 * @param {number} ms
 * @returns {Function}
 */
export const withCaseTimeout = (word, ms) => Object.defineProperties(
  (...args) => word(...withTimeout(args, ms)),
  Object.getOwnPropertyDescriptors(word),
);

// `word` carrying the door's `before` and `after` in place of Node's, each descriptor else kept.
const withHookOrder = (word) => Object.defineProperties(word, {
  before: { ...Object.getOwnPropertyDescriptor(word, 'before'), value: before },
  after: { ...Object.getOwnPropertyDescriptor(word, 'after'), value: after },
});

export const test = withHookOrder(withCaseTimeout(nodeTest, CASE_TIMEOUT));
export const it = withHookOrder(withCaseTimeout(nodeIt, CASE_TIMEOUT));
