/**
 * hooks/mods/next.js: workflow:next's gatherers. The pipeline's next step
 * (PIPELINE in stages.js), read by the engine's program
 * (workflow/ship/next.js) from the repo the chat's lines come from (workFolderAt in work-hook.js),
 * the batch in hand its work folder's: handed to the agent at each prompt (nextContext), with whether a yes of
 * the owner's in the ship pass covers the step already, printed under the final reply at each stop.
 */

import { ACTS, GIT_ACTS } from './acts.js';
import { userDirOf } from './log.js';
import { passPath } from './markers.js';
import { opening } from './owner-pass.js';
import { nextContext, stageOf } from './stages.js';
import { stopContinued } from './turn.js';
import { LINE_RUN_MS, runFeed } from './work-hook.js';

// The engine's program run once from the repo root within LINE_RUN_MS (runFeed): its `{ line }`, null for a run that failed.
const nextRead = (io, env, root, folder) => runFeed(io, env, {
  hook: 'workflow:next', script: 'ship/next.js', request: { folder }, cwd: root, timeoutMs: LINE_RUN_MS, undone: 'the next step was not read',
});

// What the yes in the session's ship pass that covers the stage <line> opens on in <root> is to, else null.
async function keptYes(io, env, line, root, session) {
  const stage = stageOf(line);
  if (stage === null || !session) return null;
  const held = await io.read(passPath(ACTS.ship.pass, session, userDirOf(env)));
  const opens = opening(held, stage, { root });
  if (opens === null) return null;
  if (GIT_ACTS.includes(opens.word)) return `the ${opens.word}`;
  if (!ACTS[opens.word].never.includes('deploy')) return 'the ship';
  // His deploy holds the steps before it by a line that leaves the deploy out, so what opens the deploy is looked for too.
  const whole = opening(held, 'deploy', { root });
  return whole === null ? 'the ship, with no deploy,' : `the ${whole.word}`;
}

/**
 * A prompt's context entry (nextContext) for the repo as it stands; a run
 * that failed is no entry, the stop saying why. The program runs beside the read of the owner's words, and the ship
 * pass is read once that wrote it, so a yes in this very message counts.
 * @param {object} io the engine calls register.js hands over (`ioOf`)
 * @param {object} env the variables the module read
 * @param {string} root the repo the chat's lines come from (workFolderAt)
 * @param {string|null} folder the work folder the chat holds (workFolderAt), null for none
 * @param {{session: string|undefined, passed: Promise<*>}} his the session id, and what ends once this message's passes are written
 * @returns {Promise<string|null>}
 */
export async function nextPromptGather(io, env, root, folder, { session, passed }) {
  const read = await nextRead({ ...io, log: () => {} }, env, root, folder);
  if (!read?.line) return null;
  await passed;
  return nextContext(read.line, await keptYes(io, env, read.line, root, session));
}

/**
 * The manager's stop: the next-step line as one owner line, never a note, or
 * the line saying why it was not read; nothing for no line or a stop already continued.
 * @param {object} io the engine calls register.js hands over (`ioOf`)
 * @param {object} env the variables the module read
 * @param {object} e the Stop event's input
 * @param {string} root the repo the chat's lines come from (workFolderAt)
 * @param {string|null} folder the work folder the chat holds (workFolderAt), null for none
 * @returns {Promise<null>}
 */
export async function nextStopGather(io, env, e, root, folder) {
  if (stopContinued(e)) return null;
  const read = await nextRead(io, env, root, folder);
  if (read?.line) io.log(read.line);
  return null;
}
