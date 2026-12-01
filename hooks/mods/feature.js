/**
 * hooks/mods/feature.js: workflow:feature's instruction, fired by the `issue`
 * owner word (wordsIn in triggers.js), once per session
 * (docs/hooks.md § workflow:feature).
 */

const CONTEXT = '[Issue work detected (#374): load the workkit:feature skill before working the issue.]';

/**
 * The instruction for a prompt, or null when it gives no `issue`. Once the
 * session's marker is set the read skips `issue`, so the count is 0.
 * @param {number} count the prompt's `issue` count (wordsIn)
 * @returns {string|null}
 */
export function featureContext(count) {
  return count > 0 ? CONTEXT : null;
}
