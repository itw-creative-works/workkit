/**
 * hooks/mods/crew.js: workflow:crew's record of a Claude session, one per
 * session in the machine folder (crewRecordPath): its id, project root,
 * transcript, model and effort. The tower lists the machine's live sessions
 * from these records alone (tower/api/lib/sessions.js), through the same
 * reader the hook merges with, so the crew list needs nothing outside the kit.
 */

import { userDirOf } from './log.js';
import { crewRecordPath, writeOrSay } from './markers.js';
import { isPlain, parseJson } from './settings.js';

// An answer as the record holds it: a non-empty string, else null.
const stringOrNull = (value) => (typeof value === 'string' && value !== '' ? value : null);

/**
 * A crew record's text: one JSON line, its keys always in this order, a
 * missing `model` or `effort` as null, then a newline.
 * @param {{session: string, cwd: string, transcript: string, model?: string|null, effort?: string|null}} record
 * @returns {string}
 */
export function crewRecordText({ session, cwd, transcript, model, effort }) {
  return `${JSON.stringify({ session, cwd, transcript, model: model ?? null, effort: effort ?? null })}\n`;
}

/**
 * A crew record read back (crewRecordText): null for no text, empty text (an
 * ended record), text that does not parse, a value that is not an object, or
 * one whose `session`, `cwd` or `transcript` is missing or not a string.
 * @param {string|null|undefined} text the record file's text
 * @returns {{session: string, cwd: string, transcript: string, model: string|null, effort: string|null}|null}
 */
export function crewRecordOf(text) {
  const value = parseJson(text);
  if (!isPlain(value)) return null;
  const [session, cwd, transcript] = [value.session, value.cwd, value.transcript].map(stringOrNull);
  if (!session || !cwd || !transcript) return null;
  return { session, cwd, transcript, model: stringOrNull(value.model), effort: stringOrNull(value.effort) };
}

// The record written (writeOrSay), a failure one owner line naming the hook and the path.
const writeRecord = (io, path, text) => writeOrSay(io, 'workflow:crew', path, text, "the session's crew record");

/**
 * The session's crew record kept: the held record read, then the session
 * root (`io.sessionRoot()`), the model (`io.model()`), the given transcript
 * and the given effort merged over it, each absent answer keeping the held
 * value; written only when its text changed. No session id reads nothing, and
 * a merge still lacking a project root or a transcript writes nothing.
 * @param {object} io the engine calls register.js hands over (`ioLoud`), its `write` one that throws on a failure
 * @param {object} env the variables the module read
 * @param {string|undefined} sessionId the event's session id
 * @param {{transcript?: string, effort?: string}} given the event's `transcript_path` and effort level, each absent when it carries none
 * @returns {Promise<null>}
 */
export async function crewGather(io, env, sessionId, { transcript, effort } = {}) {
  if (!sessionId) return null;
  const path = crewRecordPath(sessionId, userDirOf(env));
  const [heldText, root, model] = await Promise.all([io.read(path), io.sessionRoot(), io.model()]);
  const held = crewRecordOf(heldText);
  const record = {
    session: sessionId,
    cwd: stringOrNull(root) ?? held?.cwd,
    transcript: stringOrNull(transcript) ?? held?.transcript,
    model: stringOrNull(model) ?? held?.model,
    effort: stringOrNull(effort) ?? held?.effort,
  };
  if (!record.cwd || !record.transcript) return null;
  const text = crewRecordText(record);
  if (text !== heldText) await writeRecord(io, path, text);
  return null;
}

/**
 * The session's end: its crew record ended, written empty, which reads as no record.
 * @param {object} io the engine calls register.js hands over (`ioLoud`), its `write` one that throws on a failure
 * @param {object} env the variables the module read
 * @param {string|undefined} sessionId the ending session's id; none writes nothing
 * @returns {Promise<null>}
 */
export async function crewEndGather(io, env, sessionId) {
  if (!sessionId) return null;
  await writeRecord(io, crewRecordPath(sessionId, userDirOf(env)), '');
  return null;
}
