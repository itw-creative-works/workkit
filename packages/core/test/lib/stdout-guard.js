// Under Node's test runner a suite's stdout carries the result frames the runner
// reads, so a child the suite starts that would be handed that stdout is handed
// its stderr. Loaded for its effect by the door (harness.js) and by the runner's
// preload (node-test.js); outside Node's runner it changes nothing.

import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

// Node's runner sets it in every process it starts for a test file.
const UNDER_TEST_RUNNER = process.env.NODE_TEST_CONTEXT !== undefined;

// Whether a stdio array's slot hands the child this process's stdout.
const handsStdout = (slot, i) => slot === 1 || slot === process.stdout || (i === 1 && slot === 'inherit');

/**
 * The stdio a guarded call hands Node: each slot that would hand the child this
 * process's stdout gets 2, every other slot as given. `'inherit'` reads as its
 * three slots; a stdio handing stdout nowhere comes back as the same value.
 * @param {string|Array|undefined} stdio a call's `stdio` option
 * @returns {string|Array|undefined}
 */
export const guardedStdio = (stdio) => {
  const slots = stdio === 'inherit' ? ['inherit', 'inherit', 'inherit'] : stdio;
  if (!Array.isArray(slots) || !slots.some(handsStdout)) return stdio;
  return slots.map((slot, i) => (handsStdout(slot, i) ? 2 : slot));
};

// fork's stdio: Node's default inherits unless `silent`, and a string gains the ipc slot.
const forkStdio = ({ stdio, silent }) => {
  const given = stdio ?? (silent ? 'pipe' : 'inherit');
  const guarded = guardedStdio(given);
  if (guarded === given) return stdio;
  return typeof given === 'string' ? [...guarded, 'ipc'] : guarded;
};

// Where a call's options sit: second when that argument is an options object
// (`(file, options)`, execSync's `(command, options)`), else third.
const optionsAt = (given) => (given[1] !== null && typeof given[1] === 'object' && !Array.isArray(given[1]) ? 1 : 2);

// Node's own call behind one that hands it new options with the guarded stdio;
// the caller's options and its stdio array are never changed.
const wrap = (original, stdioOf) => (...given) => {
  const at = optionsAt(given);
  const options = given[at];
  const stdio = stdioOf(options ?? {});
  if (stdio === options?.stdio) return original(...given);
  const args = [...given];
  args[at] = { ...options, stdio };
  return original(...args);
};

if (UNDER_TEST_RUNNER) {
  for (const name of ['spawn', 'spawnSync', 'execSync', 'execFileSync']) {
    childProcess[name] = wrap(childProcess[name], ({ stdio }) => guardedStdio(stdio));
  }
  childProcess.fork = wrap(childProcess.fork, forkStdio);
  syncBuiltinESMExports();
}
