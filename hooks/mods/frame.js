/**
 * hooks/mods/frame.js: whose words a prompt is, the owner's or one Claude Code
 * delivered (its own, or a plugin's). The dotfiles harness's frame.js is pinned
 * to these shapes by test.
 */

// An opening tag other than the owner's paste, or a frame line anywhere; a
// plugin's frame only as a whole line, so owner prose quoting it stays his.
const TAG = /^\s*<[A-Za-z][A-Za-z0-9_.:-]*>/;
const PASTE = /^\s*<pasted_content/;
const FRAME = /\[SYSTEM NOTIFICATION - NOT USER INPUT\]|Another Claude session sent a message|<agent-message |\[Subagent hand-back\]|(?:^|\n)[ \t\r]*The \S+ plugin sent a message:[ \t\r]*(?:\n|$)/;

/**
 * Whether Claude Code delivered the prompt (a task notification, a subagent
 * hand-back, an agent message, a plugin's prompt framed by a line of its own,
 * `The <name> plugin sent a message:`) rather than the owner typing it.
 * @param {string} text the prompt
 * @returns {boolean}
 */
export function isSystemPrompt(text) {
  const prompt = String(text ?? '');
  return FRAME.test(prompt) || (TAG.test(prompt) && !PASTE.test(prompt));
}
