/**
 * Any tool's whole run as one case of a Node suite: the tool started through
 * the kit's program starter, ended a little before the suite deadline, its
 * exit deciding the case. `modCase` (lib/mods.js) stands on the same host.
 */

import { test } from './cases.js';
import { start } from './spawn.js';
import { suiteDeadline } from './suite-deadline.js';
import { howEnded } from './node-test.js';

// How long before the suite deadline the tool is ended, so the case reports first:
// room for end()'s ladder (two 1.5 s rungs, then up to 10 s after KILL), PIPE_GRACE_MS and the suite's load.
// Half the deadline at most, so a short TEST_DEADLINE still leaves the tool half of it.
const TOOL_GAP = 20000;

/**
 * One case, <name>, that runs <program> with <args>, passing on exit 0, under the
 * run's suite deadline, the tool's own TOOL_GAP before it. Any other end fails it:
 * `<lead> <how it ended>`, `notesOf(output)`, the whole output. A tool with no pid
 * goes to `notStarted(err, t)`. A bad TEST_DEADLINE throws at the call.
 * @param {string} name the case's name
 * @param {{program: string, args: string[], lead: string, cwd?: string, env?: object, detached?: boolean,
 *   skip?: string|false, notesOf?: (output: string) => string[], notStarted: (err: Error, t: object) => void}} host
 * @returns {void}
 */
export const hostCase = (name, {
  program, args, lead, cwd, env, detached = false, skip = false, notesOf = () => [], notStarted,
}) => {
  const { deadline, error } = suiteDeadline();
  if (error !== null) throw new Error(error);
  const toolDeadline = deadline - Math.min(TOOL_GAP, deadline / 2);
  test(name, { timeout: deadline, skip }, async (t) => {
    const tool = start(program, args, { cwd, env, detached, deadline: toolDeadline });
    let ended;
    try {
      ended = await tool.done;
    } catch (err) {
      // A tool with a pid started, so its rejection (a watchdog end that failed) is no start failure.
      if (tool.pid !== undefined) throw err;
      notStarted(err, t);
      return;
    }
    // What the tool's group still holds once it ended (a helper it started) is ended too: end() climbs
    // endGroup's ladder while groupLives holds, and on Windows ends nothing once the leader is gone.
    if (detached) await tool.end();
    if (ended.status === 0 && !ended.timedOut) return;
    const output = tool.output();
    const how = ended.timedOut ? `timed out after ${toolDeadline / 1000}s` : howEnded({ code: ended.status, signal: ended.signal });
    const lines = [`${lead} ${how}`, ...notesOf(output)];
    if (output.trim() !== '') lines.push(output.trimEnd());
    throw new Error(lines.join('\n'));
  });
};

/**
 * One case, <name>, that runs <command> with <args> detached, so ending it ends
 * the tool's whole process tree, and passes when it exits 0. Any other end fails
 * it, naming how the tool ended, then its whole output; one that does not start
 * fails it, `<command> did not start: <why>`. Its deadline is the run's suite
 * deadline (`TEST_DEADLINE`, else `SUITE_DEADLINE`), the tool ended a little before.
 * @param {string} name the case's name
 * @param {string} command the program to start, a bare name or a path
 * @param {string[]} [args] its arguments
 * @param {{cwd?: string, env?: object, skip?: string|false}} [options] - cwd and env go to `start`, skip to the case
 * @returns {void}
 */
export const toolCase = (name, command, args = [], { cwd, env, skip = false } = {}) => hostCase(name, {
  program: command,
  args,
  lead: command,
  cwd,
  env,
  detached: true,
  skip,
  notStarted: (err) => { throw new Error(`${command} did not start: ${err.message}`); },
});
