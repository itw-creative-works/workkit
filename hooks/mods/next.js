/**
 * hooks/mods/next.js: workflow:next's gatherers. The pipeline's next step
 * (PIPELINE in stages.js), read by the engine's program
 * (workflow/ship/next.js) from the repo the chat's lines come from (workFolderAt in work-hook.js),
 * the batch in hand its work folder's: handed to the agent at each prompt (nextContext), printed
 * under the final reply at each stop. The stop alone asks GitHub for the open issues, and the
 * session's store keeps what it heard for the prompts after it.
 */

import { BESIDE_RUN_MS } from './runs.js';
import { nextContext } from './stages.js';
import { stopContinued } from './turn.js';
import { LINE_RUN_MS, runFeed } from './work-hook.js';

/** The name in the session's store of what the last stop heard: `{ root, open }`, `open` as the program answers it. */
export const OPEN_ISSUES = 'open-issues';

// How many stops asked GitHub. A stop already continued asks nothing, so it overtakes none (nextStopGather).
let asked = 0;

// The engine's program run once from the repo root within its caller's limit (runFeed): its `{ line, open }`, null for a run that failed.
const nextRead = (io, env, root, request, timeoutMs) => runFeed(io, env, {
  hook: 'workflow:next', script: 'ship/next.js', request, cwd: root, timeoutMs, undone: 'the next step was not read',
});

/**
 * A prompt's context entry (nextContext) for the repo as it stands, the open issues the ones the last stop heard in
 * that repo; a run that failed is no entry, the stop saying why.
 * @param {object} io the engine calls register.js hands over (`ioOf`), their store the session's
 * @param {object} env the variables the module read
 * @param {string} root the repo the chat's lines come from (workFolderAt)
 * @param {string|null} folder the work folder the chat holds (workFolderAt), null for none
 * @returns {Promise<string|null>}
 */
export async function nextPromptGather(io, env, root, folder) {
  const heard = await io.storeGet(OPEN_ISSUES);
  const read = await nextRead({ ...io, log: () => {} }, env, root, { folder, open: heard?.root === root ? heard.open : null }, LINE_RUN_MS);
  return nextContext(read?.line ?? null);
}

/**
 * The manager's stop: the next-step line as one owner line, never a note, or the line saying why it was not read;
 * nothing for no line or a stop already continued. What GitHub answered is kept, none for a failed run. One a later stop
 * overtook, by asking meanwhile, keeps nothing and prints nothing, since the later one's answer is the newer.
 * @param {object} io the engine calls register.js hands over (`ioOf`), their store the session's
 * @param {object} env the variables the module read
 * @param {object} e the Stop event's input
 * @param {string} root the repo the chat's lines come from (workFolderAt)
 * @param {string|null} folder the work folder the chat holds (workFolderAt), null for none
 * @returns {Promise<null>}
 */
export async function nextStopGather(io, env, e, root, folder) {
  if (stopContinued(e)) return null;
  asked += 1;
  const own = asked;
  const isNewest = () => own === asked;
  const log = (text) => { if (isNewest()) io.log(text); };
  const read = await nextRead({ ...io, log }, env, root, { folder }, BESIDE_RUN_MS);
  if (isNewest()) await io.storeSet(OPEN_ISSUES, { root, open: read?.open ?? null });
  if (read?.line) log(read.line);
  return null;
}
