/**
 * hooks/mods/next.js: workflow:next's instruction, fired by the `next` owner
 * word (wordsIn in triggers.js) on every prompt that gives it
 * (docs/hooks.md § workflow:next).
 */

const CONTEXT = "[Owner asks what is next: run workkit batch fill, naming each other repo this session works in (workkit batch fill <owner/name>...), then workkit batch show. Answer from the plan: every batch in plan order with its status. Join related batches of one issue with workkit batch add <issue> --batch <n>. Start a batch only on the owner's go (workkit batch go <n>). Put the [Batch N/M status] line workkit batch show prints last on its own line at the top of your reply.]";

/**
 * The instruction for a prompt, or null when it gives no `next`.
 * @param {number} count the prompt's `next` count (wordsIn)
 * @returns {string|null}
 */
export function nextContext(count) {
  return count > 0 ? CONTEXT : null;
}
