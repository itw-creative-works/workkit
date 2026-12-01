/**
 * hooks/mods/pass.js: workflow:pass's instruction, fired by the `pass` owner
 * word (wordsIn in triggers.js) on every prompt that gives it
 * (docs/hooks.md § workflow:pass).
 */

/**
 * The instruction for a prompt, or null when it gives no `pass`.
 * @param {number} count the prompt's `pass` count (wordsIn)
 * @returns {string|null}
 */
export function passContext(count) {
  if (count < 1) return null;
  return `[Owner pass detected: the owner passed ${count} item(s) in this message. For each one, quote the owner's words on its issue ("QA passed by @<login>, <date>") and move it from status:qa to status:complete. An issue with no "Proof:" comment stays at status:qa: say so. Apply only a pass the owner spoke.]`;
}
