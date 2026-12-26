/**
 * hooks/mods/frame.js: whose words a prompt is, the owner's or one Claude Code
 * delivered (its own, or a plugin's): by the origin its `prompt.submit` names
 * (isOwnerOrigin) and by its text's frame (isSystemPrompt), both at once (isOwnerPrompt);
 * and which of its words are his own (unwrapped). A plugin beside the kit asks these through the `$.workkit` noun.
 */

// The kinds of `prompt.submit` origin that are the owner's; any other, one not known here included, is not.
// Never `scheduled-trigger`, a wake-up: a stored text sent at its time, bare, so only its origin tells it from his.
const OWNER_KINDS = ['composer', 'bridge', 'sdk', 'slack-ping', 'auto-continuation', 'unclassified'];

/**
 * Whether a prompt's origin can be the owner's: one of OWNER_KINDS, or none seen (undefined or null),
 * which leaves the frame test (isSystemPrompt) alone to judge the prompt.
 * @param {{kind: string}|null|undefined} origin the prompt's `prompt.submit` origin
 * @returns {boolean}
 */
export const isOwnerOrigin = (origin) => origin === undefined || origin === null || OWNER_KINDS.includes(origin.kind);

// An opening tag other than the owner's paste, or a frame line anywhere; a
// plugin's frame only as a whole line, so owner prose quoting it stays his.
const TAG = /^\s*<[A-Za-z][A-Za-z0-9_.:-]*>/;
const PASTE = /^\s*<pasted_content/;
const FRAME = /\[SYSTEM NOTIFICATION - NOT USER INPUT\]|Another Claude session sent a message|<agent-message |\[Subagent hand-back\]|(?:^|\n)[ \t\r]*The \S+ plugin sent a message:[ \t\r]*(?:\n|$)/;
// Claude Code's note after the owner allows a command auto mode blocked, quoting the command; its origin is
// `auto-continuation`, one of OWNER_KINDS, so only its opening tells it (GRANT), its form captured: `this` before one
// command, `these` before a list. GRANT_HEAD runs through the colon the quoted calls follow, which grant.js reads.
const GRANT_OPENING = String.raw`^\s*Permission granted for (this|these) exact `;
export const GRANT = new RegExp(GRANT_OPENING);
export const GRANT_HEAD = new RegExp(String.raw`${GRANT_OPENING}[^:\n]*:`);
// Claude Code's notice that another session is idle, which may quote a question: its one line and nothing else, that
// session's quoted name or address and the notice's own next words right after the tag, so any other words of his after
// the tag, quoted or not, or under a pasted notice stay his.
const IDLE_NOTICE = /^\s*\[Cross-session idle notice\] "[^\r\n]+", which you asked to be notified about[^\r\n]*(?:[\r\n]\s*)?$/;
// The line Claude Code sends when it takes up a chat again: the whole prompt, letter for letter.
const RESUMED = /^\s*Continue from where you left off\.\s*$/;
// A teammate's message or idle notice, its tag named, so a prompt opening with any other tag that holds fields stays his.
const TEAMMATE = /^\s*<teammate-message /;

/**
 * Whether Claude Code delivered the prompt (a task notification, a subagent hand-back, an agent's or a teammate's
 * message, another session's idle notice, its line for taking up a chat again, a plugin's prompt framed by a line of
 * its own, `The <name> plugin sent a message:`, a blocked command's permission grant) rather than the owner typing it.
 * @param {string} text the prompt
 * @returns {boolean}
 */
export function isSystemPrompt(text) {
  const prompt = String(text ?? '');
  return [FRAME, GRANT, IDLE_NOTICE, RESUMED, TEAMMATE].some((frame) => frame.test(prompt)) || (TAG.test(prompt) && !PASTE.test(prompt));
}

/**
 * Whether a submitted prompt is the owner's: its origin can be his, or none was seen (isOwnerOrigin), and its text
 * carries no frame (isSystemPrompt).
 * @param {string} text the prompt
 * @param {{kind: string}|null|undefined} origin the prompt's `prompt.submit` origin
 * @returns {boolean}
 */
export const isOwnerPrompt = (text, origin) => isOwnerOrigin(origin) && !isSystemPrompt(text);

// A block wrapped in a tag pair, `<name ...>` through its `</name>` in any letter case, holding no opening of its own
// name: a paste or any other text the owner did not type, the innermost first. A tag with no closing pair matches none.
const WRAPPED = /<([A-Za-z][A-Za-z0-9_.:-]*)(?:\s[^>]*)?>(?:(?!<\1[\s>])[\s\S])*?<\/\1\s*>/gi;

/**
 * A prompt with every block wrapped in a tag pair (WRAPPED) taken out, the innermost first, until nothing changes: the
 * words the owner typed around what he pasted.
 * @param {string} text the prompt
 * @returns {string} '' for none left
 */
export function unwrapped(text) {
  let own;
  let left = String(text ?? '');
  do {
    own = left;
    left = own.replace(WRAPPED, '');
  } while (left !== own);
  return own;
}
