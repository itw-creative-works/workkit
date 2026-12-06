/**
 * hooks/mods/turn.js: the turn that just ended, read off the session's
 * transcript: every entry after the last owner prompt, which manager:close-guard
 * reads; the one test of whether a stop already continued the turn (the Stop
 * hooks and safety:background-guard's two stops); and the stop's notes, which
 * the Stop holds under STOP_NOTES and the next prompt carries (stopNotesContext).
 */

import { isSystemPrompt } from './frame.js';

/** The session store key holding the stop's notes, an array of note lines. */
export const STOP_NOTES = 'stop-notes';

/**
 * Whether a stop event already continued the turn once for a stop hook: its
 * `stop_hook_active`, true or the string 'true'.
 * @param {{stop_hook_active?: boolean|string}} e the Stop or SubagentStop input
 * @returns {boolean}
 */
export const stopContinued = (e) => String(e.stop_hook_active) === 'true';

/**
 * The next prompt's first context entry for the notes the last stop held, or
 * null for none: each note to act on in this turn, never by sending that reply again.
 * @param {string[]|undefined} notes the STOP_NOTES store value, undefined when the key is absent
 * @returns {string|null}
 */
export function stopNotesContext(notes) {
  if (!Array.isArray(notes) || notes.length === 0) return null;
  return `[workkit, at your last stop: ${notes.join(' ')} Act on each in this turn; never send that reply again, whole or corrected.]`;
}

// An owner prompt: a user entry with text, carrying no tool results, that
// Claude Code did not deliver itself.
const isOwnerPrompt = (message, isSystem) => message.role === 'user'
  && Boolean(message.text)
  && !(message.toolResults?.length > 0)
  && !isSystem(message.text);

/**
 * The turn's entries: every one after the last owner prompt; none in view is
 * an empty turn.
 * @param {object[]} messages the transcript, the session's SessionMessage rows
 * @param {(text: string) => boolean} [isSystem] the frame test, mods/frame.js's by default
 * @returns {object[]}
 */
export function turnMessages(messages, isSystem = isSystemPrompt) {
  const start = messages.findLastIndex((message) => isOwnerPrompt(message, isSystem));
  return start === -1 ? [] : messages.slice(start + 1);
}
