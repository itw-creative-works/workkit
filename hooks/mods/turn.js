/**
 * hooks/mods/turn.js: the turn that just ended, read off the session's
 * transcript: every entry after the last owner prompt, which manager:close-guard
 * reads, and the agent's words in it, which the owner-word reader judges a bare
 * yes and a repo's name by (agentWords); the one test of whether a stop already continued the turn
 * (the Stop hooks and safety:background-guard's two stops); and the stop's notes, which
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

// Each change of the held notes, made one after the other, since a stop may add one while a prompt drops those it carried.
let changes = Promise.resolve();
const changeNotes = (io, change) => {
  changes = changes.then(async () => {
    const left = change((await io.storeGet(STOP_NOTES)) ?? []);
    await (left.length > 0 ? io.storeSet(STOP_NOTES, left) : io.storeDrop(STOP_NOTES));
  });
  return changes;
};

// The held notes less the carried ones, each taken out once, so the same finding of a later stop stays.
const notesLeft = (held, carried) => carried.reduce((left, note) => {
  const at = left.indexOf(note);
  return at === -1 ? left : left.toSpliced(at, 1);
}, held);

/**
 * A stop's notes: each one owner line, then held after any still there, for the next prompt to carry.
 * @param {{storeGet: function, storeSet: function, storeDrop: function, log: function}} io the engine calls (`ioOf`),
 *   their store the session's
 * @param {string[]} notes the stop's findings, [] for none
 */
export async function holdStopNotes(io, notes) {
  if (notes.length === 0) return;
  for (const note of notes) io.log(note);
  await changeNotes(io, (held) => [...held, ...notes]);
}

/**
 * The held notes as a prompt's entry (stopNotesContext), an owner prompt's and a harness frame's alike.
 * @param {object} io holdStopNotes's
 * @returns {Promise<{context: string, over: () => Promise<void>}|null>} `over` drops the notes this prompt carried; null for none
 */
export async function stopNotesGather(io) {
  const notes = await io.storeGet(STOP_NOTES);
  const context = stopNotesContext(notes);
  return context && { context, over: () => changeNotes(io, (held) => notesLeft(held, notes)) };
}

// Whether a transcript row is an owner prompt: a user entry with text, carrying no tool results, that
// Claude Code did not deliver itself.
const isOwnerRow = (message, isSystem) => message.role === 'user'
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
  const start = messages.findLastIndex((message) => isOwnerRow(message, isSystem));
  return start === -1 ? [] : messages.slice(start + 1);
}

// The most of the agent's words agentWords answers, in characters.
const AGENT_WORDS_MAX = 16000;

/**
 * What the agent said since the owner's previous message: the text of its rows there, a blank line
 * between two so that neither runs into the other, the last AGENT_WORDS_MAX characters of it. A last
 * row that is the message being read is left out; any other owner prompt there is his previous
 * message, which the agent has not answered.
 * @param {object[]} messages the transcript, the session's SessionMessage rows
 * @param {string} prompt the message being read
 * @returns {string} '' when it said nothing, or no owner prompt is in view
 */
export function agentWords(messages, prompt) {
  const last = messages.at(-1);
  const before = last && isOwnerRow(last, isSystemPrompt) && last.text === prompt ? messages.slice(0, -1) : messages;
  const texts = turnMessages(before).filter((message) => message.role === 'assistant' && message.text).map((message) => message.text);
  return texts.join('\n\n').slice(-AGENT_WORDS_MAX);
}
