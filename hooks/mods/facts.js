/**
 * hooks/mods/facts.js: the facts a Bash guard reads, built over the engine
 * calls. Apart from the guard lists, so the `gh` shim's gate and the git
 * hooks' judge build theirs without loading every guard (the write checks
 * among them).
 */

import { shellEnvOf, windowsKit } from './markers.js';
import { originless } from './optin.js';

/**
 * The variables as a guard reads them: each folder the one Git Bash means, so
 * every marker read and every machine-folder read lands where the shell wrote.
 * @param {{pluginRoot: string}} io the engine calls
 * @param {object} env the variables the module read
 * @returns {object}
 */
export const guardEnv = (io, env) => shellEnvOf(env, windowsKit(io.pluginRoot) ? 'win32' : 'posix');

/**
 * The Bash guards' facts, no command text among them: the call's folder,
 * `run_in_background`, the caller's agent id, whether the command names the capture file,
 * and for a call that already ran its gh journal lines (the chat's own, and all), start time, repo roots and session id;
 * then the variables, the reads and the programs run, the io's `write`
 * (docs:change-tracker's fingerprint), a marker's locked edit (the real machine's io alone), the session store and the kit's folder. The gh shim's gate and the git hooks' judge build theirs here too.
 * @param {object} io the engine calls register.js hands over (`ioOf`), or the real machine's (workflow/lib/io.js)
 * @param {object} env the variables the module read
 * @param {{cwd: string, background?: boolean, agent?: string|null, lines?: object[], namesCapture?: boolean, since?: number|null, roots?: string[], session?: string|null}} call
 *   `agent` null on the main loop, `lines` journalLines entries, every one the call left, `since` epoch ms, `roots` the opted-in roots (runChain keeps them), `session` the chain's session id, null for none
 * @returns {object}
 */
export function bashFacts(io, env, { cwd, background = false, agent = null, lines = [], namesCapture = false, since = null, roots = [], session = null }) {
  let origin = null;
  const shellEnv = guardEnv(io, env);
  return {
    cwd,
    background,
    agent,
    // A guard acts on its chat's own writes; a line is another chat's only when both name a session and the two differ.
    lines: lines.filter((line) => !line.session || !session || line.session === session),
    // For the batch plan alone, whose issues any chat can move.
    allLines: lines,
    namesCapture,
    since,
    roots,
    session,
    env: shellEnv,
    originless: () => (origin ??= originless(cwd, { ...io, env: shellEnv })),
    exists: io.exists,
    top: io.top,
    read: io.read,
    list: io.list,
    run: io.run,
    pluginRoot: io.pluginRoot,
    stat: io.stat,
    real: io.real,
    write: io.write,
    editMarker: io.editMarker,
    now: io.now,
    log: io.log,
    debug: io.debug,
    storeGet: io.storeGet,
    storeSet: io.storeSet,
  };
}
