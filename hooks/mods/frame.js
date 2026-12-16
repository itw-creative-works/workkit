/**
 * hooks/mods/frame.js: whose words a prompt is, the owner's or one Claude Code
 * delivered (its own, or a plugin's): by the origin its `prompt.submit` names
 * (isOwnerOrigin) and by its text's frame (isSystemPrompt). The dotfiles
 * harness's frame.js is pinned to these frame shapes by test.
 */

// The kinds of `prompt.submit` origin that are the owner's; any other, one not known here included, is not.
const OWNER_KINDS = ['composer', 'bridge', 'sdk', 'slack-ping', 'auto-continuation', 'scheduled-trigger', 'unclassified'];

/**
 * Whether a prompt's origin can be the owner's: one of OWNER_KINDS, or none seen,
 * which leaves the frame test (isSystemPrompt) alone to judge the prompt.
 * @param {{kind: string}|undefined} origin the prompt's `prompt.submit` origin
 * @returns {boolean}
 */
export const isOwnerOrigin = (origin) => origin === undefined || OWNER_KINDS.includes(origin?.kind);

// An opening tag other than the owner's paste, or a frame line anywhere; a
// plugin's frame only as a whole line, so owner prose quoting it stays his.
const TAG = /^\s*<[A-Za-z][A-Za-z0-9_.:-]*>/;
const PASTE = /^\s*<pasted_content/;
const FRAME = /\[SYSTEM NOTIFICATION - NOT USER INPUT\]|Another Claude session sent a message|<agent-message |\[Subagent hand-back\]|(?:^|\n)[ \t\r]*The \S+ plugin sent a message:[ \t\r]*(?:\n|$)/;
// Claude Code's note after the owner allows a command auto mode blocked, quoting the command; its origin is
// `auto-continuation`, one of OWNER_KINDS, so only its opening tells it; its quoted git calls are read in grant.js.
export const GRANT = /^\s*Permission granted for (?:this|these) exact /;

/**
 * Whether Claude Code delivered the prompt (a task notification, a subagent
 * hand-back, an agent message, a plugin's prompt framed by a line of its own,
 * `The <name> plugin sent a message:`, a blocked command's permission grant) rather than the owner typing it.
 * @param {string} text the prompt
 * @returns {boolean}
 */
export function isSystemPrompt(text) {
  const prompt = String(text ?? '');
  return FRAME.test(prompt) || GRANT.test(prompt) || (TAG.test(prompt) && !PASTE.test(prompt));
}
