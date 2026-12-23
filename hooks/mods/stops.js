/**
 * hooks/mods/stops.js: the main chat's stops and the owner's prompts as each sees the other, kept in this module's memory:
 * how many stops began, which last recorded an ask, whether one still runs, and his prompts not read yet. While a stop runs
 * Claude Code runs the prompt hook of a message he sends at once, so it waits here for that stop and for his messages before
 * it; at any other time Claude Code holds the message until the turn is over (docs/hooks.md § Owner words).
 */

import { READ_LIMIT_MS, TRY_LIMIT_MS } from './owner-reader.js';

// The most a prompt waits for each thing before it, in pauses of a second: a stop's read of the agent's questions and the
// two runs that write its asks (askStopGather in ask-hook.js), more than a prompt's own read and its one run take.
const PAUSE_MS = 1000;
const MAX_PAUSES = (READ_LIMIT_MS + 2 * TRY_LIMIT_MS) / PAUSE_MS;

const running = new Set();
// His prompts waiting or being read, in the order he sent them.
const prompts = new Set();
let begun = 0;
let asking = 0;

/** How many stops began. The reply is on his screen once its stop begins, so a message he sent before one had not seen it. */
export const stopsBegun = () => begun;

/** The stop that last recorded an ask, by its place among them; 0 for none. */
export const lastAsking = () => asking;

/**
 * One stop's own part, run while the prompts wait for it, however it ends.
 * @param {() => Promise<boolean>} part the part, answering whether it recorded an ask
 */
export async function duringStop(part) {
  begun += 1;
  const stop = begun;
  running.add(stop);
  try {
    if (await part()) asking = stop;
  } finally {
    running.delete(stop);
  }
}

/**
 * One prompt's own part, run whole before the next one of his is read, so his last word wins. The part takes its turn, for
 * a prompt that is his: a wait until no stop runs and none of his before it is left, his interrupt, or MAX_PAUSES for each.
 * @param {(turn: (clock: {sleep: (ms: number) => Promise<*>, signal: AbortSignal}) => Promise<void>) => Promise<*>} part the
 *   part; `turn` takes askUntilRead's clock (owner-reader.js)
 * @returns {Promise<*>} the part's own answer
 */
export async function duringPrompt(part) {
  const prompt = {};
  const turn = async ({ sleep, signal }) => {
    prompts.add(prompt);
    const most = MAX_PAUSES * prompts.size;
    const isNext = () => running.size === 0 && [...prompts][0] === prompt;
    for (let pauses = 0; !isNext() && !signal.aborted && pauses < most; pauses += 1) await sleep(PAUSE_MS);
  };
  try {
    return await part(turn);
  } finally {
    prompts.delete(prompt);
  }
}
