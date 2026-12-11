/**
 * hooks/mods/next.js: workflow:next's gatherers. The pipeline's next step
 * (PIPELINE in stages.js), read by the engine's program
 * (workflow/ship/next.js) from the session's opted-in repo root: handed to the
 * agent at each prompt (nextContext), printed under the final reply at each stop.
 */

import { engineDirOf } from './log.js';
import { READER_LIMIT_MS } from './owner-reader.js';
import { nextContext } from './stages.js';
import { lastErrLine } from './text.js';
import { stopContinued } from './turn.js';

// The engine's program run once from the repo root within READER_LIMIT_MS:
// `{ line }`, null for nothing pending, or `{ why }` for a run that failed.
async function nextRead(io, env, root) {
  const ran = await io.run(['node', `${engineDirOf(env, io.pluginRoot)}/ship/next.js`], { cwd: root, timeoutMs: READER_LIMIT_MS });
  if (ran.exitCode !== 0) return { why: lastErrLine(ran.stderr, `the program exited ${ran.exitCode}`) };
  return { line: String(ran.stdout ?? '').trim() || null };
}

/**
 * A prompt's context entry (nextContext) for the repo as it stands; a run
 * that failed is no entry, the stop saying why.
 * @param {object} io the engine calls register.js hands over (`ioOf`)
 * @param {object} env the variables the module read
 * @param {string} root the opted-in repo root (batchRoot)
 * @returns {Promise<string|null>}
 */
export async function nextPromptGather(io, env, root) {
  const read = await nextRead(io, env, root);
  return nextContext(read.line);
}

/**
 * The manager's stop: the next-step line as one owner line, never a note, or
 * the line saying why it was not read; nothing for no line or a stop already continued.
 * @param {object} io the engine calls register.js hands over (`ioOf`)
 * @param {object} env the variables the module read
 * @param {object} e the Stop event's input
 * @param {string} root the opted-in repo root (batchRoot)
 * @returns {Promise<null>}
 */
export async function nextStopGather(io, env, e, root) {
  if (stopContinued(e)) return null;
  const read = await nextRead(io, env, root);
  if (read.why) io.log(`workflow:next: the next step was not read (${read.why})`);
  else if (read.line) io.log(read.line);
  return null;
}
