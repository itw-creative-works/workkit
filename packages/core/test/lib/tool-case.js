/**
 * Any tool's whole run as one case of a Node suite: the tool started through
 * the kit's program starter, ended a little before the suite timeout, its
 * exit deciding the case. `modCase` (lib/mods.js) stands on the same host.
 */

import { test } from './cases.js';
import { start } from './spawn.js';
import { suiteTimeoutOf, unranCall } from './suite-timeout.js';
import { howEnded } from './node-test.js';
import { checkOptions } from './options.js';

// The options `toolCase` takes; any other key throws (lib/options.js).
const TOOL_OPTIONS = ['cwd', 'env', 'skip'];

// How long before the suite timeout the tool is ended, so the case reports first:
// room for end()'s ladder (two 1.5 s rungs, then up to 10 s after KILL), PIPE_GRACE_MS and the suite's load.
// Half the timeout at most, so a short suite timeout still leaves the tool half of it.
const TOOL_GAP = 20000;

/**
 * One case, <name>, that runs <program> with <args>, passing on exit 0, under the
 * file's suite timeout, the tool's own TOOL_GAP before it. Any other end fails it:
 * `<lead> <how it ended>`, `notesOf(output)`, the whole output. A tool with no pid
 * goes to `notStarted(err, t)`. A bad WORKKIT_SUITE_TIMEOUT throws at the call, and
 * so does a suiteTimeout() the runner read that has not run before it.
 * @param {string} name the case's name
 * @param {{program: string, args: string[], lead: string, cwd?: string, env?: object, detached?: boolean,
 *   skip?: string|false, notesOf?: (output: string) => string[], notStarted: (err: Error, t: object) => void}} host
 * @returns {void}
 */
export const hostCase = (name, {
  program, args, lead, cwd, env, detached = false, skip = false, notesOf = () => [], notStarted,
}) => {
  const { timeout, error } = suiteTimeoutOf();
  if (error !== null) throw new Error(error);
  const unran = unranCall();
  if (unran !== null) throw new Error(unran);
  const toolTimeout = timeout - Math.min(TOOL_GAP, timeout / 2);
  test(name, { timeout, skip }, async (t) => {
    const tool = start(program, args, { cwd, env, detached, timeout: toolTimeout });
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
    const how = ended.timedOut ? `timed out after ${toolTimeout}ms` : howEnded({ code: ended.status, signal: ended.signal });
    const lines = [`${lead} ${how}`, ...notesOf(output)];
    if (output.trim() !== '') lines.push(output.trimEnd());
    throw new Error(lines.join('\n'));
  });
};

/**
 * One case, <name>, that runs <command> with <args> detached, so ending it ends
 * the tool's whole process tree, and passes when it exits 0. Any other end fails
 * it, naming how the tool ended, then its whole output; one that does not start
 * fails it, `<command> did not start: <why>`. Its timeout is the file's suite timeout
 * (its `suiteTimeout`, else `WORKKIT_SUITE_TIMEOUT`, else `SUITE_TIMEOUT`), the tool ended a little before.
 * @param {string} name the case's name
 * @param {string} command the program to start, a bare name or a path
 * @param {string[]} [args] its arguments
 * @param {{cwd?: string, env?: object, skip?: string|false}} [options] - cwd and env go to `start`, skip to the case; any other key throws
 * @returns {void}
 */
export const toolCase = (name, command, args = [], options = {}) => {
  checkOptions('toolCase', options, TOOL_OPTIONS);
  const { cwd, env, skip = false } = options;
  hostCase(name, {
    program: command,
    args,
    lead: command,
    cwd,
    env,
    detached: true,
    skip,
    notStarted: (err) => { throw new Error(`${command} did not start: ${err.message}`); },
  });
};
