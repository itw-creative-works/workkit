// The timeout a suite file runs under: its own `suiteTimeout(<ms>)`, else the
// run's WORKKIT_SUITE_TIMEOUT, else SUITE_TIMEOUT. The runner (test/run.js)
// reads the call from a suite's text, the hosted cases (lib/tool-case.js) the
// value the call recorded. The memory limit (lib/suite-memory.js) reads its own
// variable by the same rule. The door re-exports `suiteTimeout` alone.

import { inspect } from 'node:util';
import { SUITE_TIMEOUT } from './process.js';
import { literalCalls } from './door-calls.js';

// The most a value may be: node's timers hold 2^31 - 1 ms at most.
const MAX_TIMEOUT = 2147483647;

// A whole-number literal as written, decimal digits with a `_` between two of them;
// the value rule takes one with no leading zero, so `010` and `0_10` are refused.
const WHOLE = /\d+(?:_\d+)*/;
const WHOLE_TEXT = /^[1-9]\d*(?:_\d+)*$/;

const ONCE = 'suiteTimeout() is called once';
const ONE_LITERAL = 'suiteTimeout() takes one whole-number literal';
const BEFORE_HOSTED = 'suiteTimeout() comes before the first toolCase or modCase';
const UNREAD = 'suiteTimeout() must be called by its own name at the top level, where the runner reads it';

// The variable the runner's worker hands its suite: the ms the runner read from the
// file's text, empty for none. Taken out at load, so a program the suite starts never reads it.
export const FILE_TIMEOUT_VAR = 'WORKKIT_SUITE_FILE_TIMEOUT';
const runnerRead = process.env[FILE_TIMEOUT_VAR];
delete process.env[FILE_TIMEOUT_VAR];

// The line a value outside the rule stops a run or a file with.
const refused = (name, value, unit = 'milliseconds') => `${name} must be a positive whole number of ${unit}, got ${value}`;

// A hosted case's line for a call the runner read from the text that has not run before it.
const neverRan = (ms) => `suiteTimeout(${ms}) was read by the runner but never ran before the first toolCase or modCase`;

const inRange = (value) => value > 0 && value <= MAX_TIMEOUT;

// The number <text> names by the value rule, else null.
const wholeOf = (text) => {
  if (!WHOLE_TEXT.test(text)) return null;
  const value = Number(text.replaceAll('_', ''));
  return inRange(value) ? value : null;
};

/**
 * The number the variable <name> sets for the run, by the value rule every one is
 * read by: null when it is unset, and for a value outside the rule the line it stops a run with.
 * @param {string} name
 * @param {string} unit what it counts, `milliseconds`
 * @returns {{value: number|null, error: string|null}}
 */
export const runValueOf = (name, unit) => {
  const raw = process.env[name];
  const value = raw === undefined ? null : wholeOf(raw);
  if (raw === undefined || value !== null) return { value, error: null };
  // An empty value is quoted, so the line shows what was set.
  return { value: null, error: refused(name, raw === '' ? inspect(raw) : raw, unit) };
};

// The ms this file's suiteTimeout() recorded, and whether a hosted case has read the timeout.
let recorded = null;
let taken = false;

/**
 * This suite file's own timeout in ms, over WORKKIT_SUITE_TIMEOUT and
 * SUITE_TIMEOUT, for the runner's watchdog and this file's toolCase and modCase.
 * One call, at the top level, before the first toolCase or modCase; a value
 * that is no positive whole number up to MAX_TIMEOUT throws, and under the
 * runner so does one other than the value it read from the file's text.
 * @param {number} ms
 * @returns {void}
 */
export const suiteTimeout = (ms) => {
  if (recorded !== null) throw new Error(ONCE);
  if (taken) throw new Error(BEFORE_HOSTED);
  if (!Number.isInteger(ms) || !inRange(ms)) throw new Error(refused('suiteTimeout', inspect(ms)));
  if (runnerRead !== undefined && runnerRead !== String(ms)) throw new Error(UNREAD);
  recorded = ms;
};

/**
 * The timeout a suite file runs under, in ms: <own>, else WORKKIT_SUITE_TIMEOUT,
 * else SUITE_TIMEOUT. A WORKKIT_SUITE_TIMEOUT outside the value rule is no
 * timeout but the line it stops a run with, whatever <own> holds.
 * @param {number|null} [own] the file's own ms, null for none; the value suiteTimeout() recorded when left out
 * @returns {{timeout: number|null, error: string|null}}
 */
export const suiteTimeoutOf = (own = recorded) => {
  // A read value is a taken one: a later suiteTimeout() would not reach its case.
  taken = true;
  const { value, error } = runValueOf('WORKKIT_SUITE_TIMEOUT', 'milliseconds');
  if (error !== null) return { timeout: null, error };
  return { timeout: own ?? value ?? SUITE_TIMEOUT, error: null };
};

/**
 * The ms this suite's process has in all, for a wait that has to end before the runner ends
 * the suite: what suiteTimeoutOf answers, but a read of it takes nothing from a later suiteTimeout().
 * @returns {number}
 */
export const suiteLimit = () => recorded || Number(runnerRead) || runValueOf('WORKKIT_SUITE_TIMEOUT', 'milliseconds').value || SUITE_TIMEOUT;

/**
 * The line for a suiteTimeout() call the runner read from the file's text that has
 * not run yet, else null: a hosted case asks it at its call, so under the runner a
 * call placed after the case, or never run, fails the file there.
 * @returns {string|null}
 */
export const unranCall = () => (recorded === null && runnerRead ? neverRan(runnerRead) : null);

/**
 * The timeout <text>, one suite's source, states through its suiteTimeout()
 * call, read without running it: null when it holds none. A bad call is no
 * timeout but `<line>: <message>`.
 * @param {string} text
 * @returns {{timeout: number|null, error: string|null}}
 */
export const fileTimeout = (text) => {
  const [first, second] = literalCalls(text, 'suiteTimeout', WHOLE);
  const fail = (line, message) => ({ timeout: null, error: `${line}: ${message}` });
  if (first === undefined) return { timeout: null, error: null };
  if (first.args === null || first.args.length !== 1) return fail(first.line, ONE_LITERAL);
  const ms = wholeOf(first.args[0]);
  if (ms === null) return fail(first.line, refused('suiteTimeout', first.args[0]));
  if (second !== undefined) return fail(second.line, ONCE);
  return { timeout: ms, error: null };
};
