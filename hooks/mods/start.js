/**
 * hooks/mods/start.js: a chat's start, held for its first prompt so that opening a chat starts no program: the event
 * the start's steps take, and those that began, so that after his interrupt the next prompt runs only what it cut off
 * (docs/hooks.md § The hooks module, the start's steps). This module's memory holds it; the store's copy is what a
 * reload reads, since a write there can fail while another chat has the store's lock.
 */

// The name in the session's store of the start that waits.
const START = 'start';

// The start each session still owes its steps, by its id, null once their contexts were handed on: the event they take,
// with `steps`, those that began, by name (runStep), `isAsked`, whether a message asked for them, and `landing`, the
// opening's writes on their way.
const waiting = new Map();

const eventOf = (session, { transcript, ...fields }, landing) => ({
  ...fields, session_id: session, transcript_path: transcript, steps: new Map(), isAsked: false, landing,
});

/**
 * Holds a start for the chat's first prompt; the opening waits for none of its writes.
 * @param {{storeSet: function}} io the engine calls (`ioOf`), their store the session's
 * @param {object} e the SessionStart input, its `session_id`, `source`, `cwd` and `transcript_path`
 * @param {string|null} previous the session a `/clear`'s start follows (startFollows in work-hook.js)
 * @param {number} at the moment of the opening, in milliseconds
 * @param {Array<Promise<*>>} writes the opening's other writes on their way, none of which rejects
 */
export function holdStart(io, e, previous, at, writes) {
  const start = {
    source: e.source, cwd: e.cwd, transcript: e.transcript_path ?? null, previous, at,
  };
  waiting.set(e.session_id, eventOf(e.session_id, start, Promise.all([io.storeSet(START, start), ...writes])));
}

/**
 * The start that waits, as the event its steps take: the SessionStart input's fields with `previous` and `at`.
 * @param {{storeGet: function}} io the engine calls (`ioOf`), their store the session's
 * @param {string|undefined} session the session id
 * @returns {Promise<object|null>} null when none waits
 */
export async function waitingStart(io, session) {
  if (!waiting.has(session)) {
    const kept = await io.storeGet(START);
    waiting.set(session, kept ? eventOf(session, kept, null) : null);
  }
  return waiting.get(session);
}

/**
 * The start a compaction runs the steps for: the one that still waits, else its own, which follows no session and whose
 * moment is now.
 * @param {{storeGet: function}} io waitingStart's
 * @param {object} e the SessionStart input
 * @returns {Promise<object>} waitingStart's event
 */
export const compactedStart = async (io, e) => (await waitingStart(io, e.session_id)) ?? {
  ...e, previous: null, at: null, steps: new Map(), landing: null,
};

/**
 * One step of a start, run once however many prompts ask for it. His interrupt ends the program of one still running and
 * lets none start, so the next prompt runs that step again, once the cut run is over: it may not be yet, since no prompt
 * waits for `state-due`.
 * @param {{steps: Map<string, {answer: Promise<*>, isCut: () => boolean}>}} start waitingStart's or compactedStart's event
 * @param {string} name the step
 * @param {AbortSignal} signal the event's, which his interrupt aborts
 * @param {() => Promise<*>} run the step, which never rejects
 * @returns {Promise<*>|null} its answer; null for a step not begun before his interrupt
 */
export function runStep({ steps }, name, signal, run) {
  const begun = steps.get(name);
  if (signal.aborted || (begun && !begun.isCut())) return begun?.answer ?? null;
  let isOver = false;
  const answer = Promise.resolve(begun?.answer).then(run).then((said) => {
    isOver = !signal.aborted;
    return said;
  });
  steps.set(name, { answer, isCut: () => !isOver && signal.aborted });
  return answer;
}

/**
 * The start is over: its steps' contexts were handed on.
 * @param {{storeDrop: function}} io the engine calls, their store the session's
 * @param {string|undefined} session the session id
 */
export async function endStart(io, session) {
  waiting.set(session, null);
  await io.storeDrop(START);
}

/**
 * Whether the chat was only opened: its start waits and no message asked for its steps. Answered once the opening's writes
 * landed, so a drop of the session's keys right after it leaves none.
 * @param {{storeGet: function}} io waitingStart's
 * @param {string|undefined} session the session id
 * @returns {Promise<boolean>}
 */
export async function onlyOpened(io, session) {
  const start = await waitingStart(io, session);
  await start?.landing;
  return start !== null && !start.isAsked;
}
