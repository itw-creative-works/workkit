/**
 * Watching a process a suite started without waiting for it: whether a pid is
 * alive, a pid read from the file a script left (at once, or as none until it
 * is whole), the deadlines: the spawn deadline, the case deadline, the
 * suite deadline and the pipe grace, and whether a wait on one timed out.
 */

import fs from 'node:fs';
import { AssertionError } from 'node:assert';
import { ended } from './proc-state.js';

/**
 * The cap every spawn a suite makes carries (`timeout:` on spawnSync, the
 * `timeout` a positive `t.waitFor` passes): wide enough for a loaded pool,
 * since a case asserts order and never a duration.
 */
export const SPAWN_DEADLINE = 60000;

// The `timeout` the door's `test` and `it` give a case that states none.
export const CASE_DEADLINE = 120000;

// How long the runner waits for one suite file's worker to close before it
// ends the worker's process group; `TEST_DEADLINE=<seconds>` sets it for a run.
export const SUITE_DEADLINE = 600000;

// How long a child's pipes stay open past its exit, for a grandchild still
// holding them; the child's own output is already in the pipe by then.
export const PIPE_GRACE_MS = 1000;

/**
 * Whether <err>, a `t.waitFor` rejection, timed out on an assertion: its last
 * look's error, the `cause`, is Node's AssertionError. A negative wait passes it
 * as `assert.rejects`' validation, so a condition that threw anything else fails.
 * @param {Error} err
 * @returns {boolean}
 */
export const waitTimedOut = (err) => err.cause instanceof AssertionError;

/**
 * Whether <pid> names a live process this user may signal; false for anything
 * but a positive integer, since 0 or a negative pid reaches a whole group, and
 * for a process that ended and is not yet collected.
 */
export const alive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); } catch { return false; }
  return !ended(pid);
};

/** The pid a script wrote to <file>, as a number. */
export const readPid = (file) => Number(fs.readFileSync(file, 'utf8').trim());

/**
 * The pid <file> holds, or 0 while it is absent, empty or not yet a whole
 * number: a shell's `echo $$ >` leaves the file empty between opening and
 * writing it. 0, never a pid, since a signal to 0 reaches the caller's group.
 * @param {string} file
 * @returns {number}
 */
export const pidIn = (file) => {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return 0;
    throw e;
  }
  return /^\d+\s*$/.test(text) ? Number(text.trim()) : 0;
};
