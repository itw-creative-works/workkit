/**
 * hooks/mods/awake.js: the rules of the computer's keep-awake list, one home for the hooks module and the engine's
 * Node files: where the list is kept, what a hold may say, its file's text, whether one stands, when one is over, what
 * the holds together ask for, and the list as a person reads it. What asks and what holds is workflow/awake/.
 */

import { pad } from './log.js';
import { isPlain, parseJson } from './settings.js';
import { wordsOf } from './text.js';

/** The ms between two looks the manager takes at the list. */
export const LOOK_MS = 10000;

/** The age in ms past which the manager's sign of life is stale: three looks. */
export const STALE_MS = 30000;

const MINUTE_MS = 60000;

// A hold's id names its file.
const ID = /^[A-Za-z0-9._-]+$/;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Where the machine folder keeps the list: its holds' folder, the manager's own record, whose change time is its sign
 * of life, and its lock.
 * @param {string} userDir the machine folder (userDirOf in log.js)
 * @returns {{holds: string, state: string, lock: string}}
 */
export const awakePaths = (userDir) => ({
  holds: `${userDir}/awake/holds`, state: `${userDir}/awake/manager.json`, lock: `${userDir}/awake/manager.lock`,
});

/**
 * One hold's file, let go once it is gone or empty.
 * @param {string} userDir the machine folder
 * @param {string} id the hold's id
 * @returns {string}
 */
export const holdFile = (userDir, id) => `${awakePaths(userDir).holds}/${id}.json`;

/**
 * What is wrong with a hold a program asks for, naming the field.
 * @param {*} hold
 * @returns {string|null} null for a hold that can be asked; one with no `id` is, since the ask names it by its owner
 */
export function holdFault(hold) {
  if (!isPlain(hold)) return `a hold must be an object, got ${JSON.stringify(hold)}`;
  const {
    id, what, until, quiet,
  } = hold;
  if (id !== undefined && !(typeof id === 'string' && ID.test(id))) return `id must be letters, digits, ".", "_" and "-", got ${JSON.stringify(id)}`;
  if (typeof what !== 'string' || what.trim() === '') return `what must say in words what holds the computer awake, got ${JSON.stringify(what)}`;
  if (until !== undefined && !Number.isFinite(until)) return `until must be a time in milliseconds, got ${JSON.stringify(until)}`;
  if (quiet !== undefined) {
    if (!isPlain(quiet)) return `quiet must be an object, got ${JSON.stringify(quiet)}`;
    if (!Number.isFinite(quiet.minutes) || quiet.minutes <= 0) return `quiet.minutes must be a number above 0, got ${JSON.stringify(quiet.minutes)}`;
    if (!Array.isArray(quiet.paths) || !quiet.paths.every((at) => typeof at === 'string' && at !== '')) return `quiet.paths must be a list of files and folders, got ${JSON.stringify(quiet.paths)}`;
  }
  const flag = ['screen', 'strict'].find((name) => hold[name] !== undefined && typeof hold[name] !== 'boolean');
  return flag === undefined ? null : `${flag} must be true or false, got ${JSON.stringify(hold[flag])}`;
}

/**
 * The process id a run's id starts with (runId in workflow/lib/run-id.js).
 * @param {string} run
 * @returns {number}
 */
export const runPid = (run) => Number(/^\d+/.exec(run)?.[0]);

/**
 * A hold's file as it is written.
 * @param {object} hold the ask, with its id
 * @param {{owner: string, since: number}} asked the run that owns it, and when it was asked
 * @returns {string}
 */
export const holdText = ({
  id, what, until, quiet, screen, strict,
}, { owner, since }) => `${JSON.stringify({
  id, what, owner, since, until, quiet, screen, strict,
}, null, 2)}\n`;

/**
 * The hold a file's text records.
 * @param {string|null} text the file's text, null where there is none
 * @returns {object|null} null for no text, an emptied one, or one that is no hold's record
 */
export function recordOf(text) {
  const record = parseJson(text);
  if (holdFault(record) !== null || typeof record.id !== 'string') return null;
  return /^\d+(?:-|$)/.test(record.owner) && Number.isFinite(record.since) ? record : null;
}

/** What a program asked for, in one order and with each flag spelled out, so two asks compare as text. */
const askText = ({
  id, what, until, quiet, screen, strict,
}) => JSON.stringify([id, what, until, quiet?.minutes, quiet?.paths, screen === true, strict === true]);

/**
 * Whether two holds ask for the same: a record and the ask made again.
 * @param {object} one
 * @param {object} other
 * @returns {boolean}
 */
export const sameAsk = (one, other) => askText(one) === askText(other);

/**
 * Whether the manager's sign of life is fresh; one from the future, as after a clock set back, is not.
 * @param {number|null} beatMs the change time of its record in ms, null or 0 for none
 * @param {number} now the time in ms
 * @param {number} [staleMs]
 * @returns {boolean}
 */
export const isFresh = (beatMs, now, staleMs = STALE_MS) => Math.abs(now - beatMs) <= staleMs;

/**
 * Whether a hold stands with no program asked: its file's text is this hold, `until` and all, and the manager's sign of
 * life is fresh.
 * @param {{text: string|null, hold: object, beatMs: number|null, now: number}} facts
 * @returns {boolean}
 */
export function stands({
  text, hold, beatMs, now,
}) {
  const held = parseJson(text);
  return isPlain(held) && sameAsk(held, hold) && isFresh(beatMs, now);
}

/**
 * Whether a hold's files may have gone quiet: the newest change known, never one before the ask, is older than its
 * minutes. So a chat that woke up after hours is not over at its first look.
 * @param {object} record the hold's record
 * @param {number} now the time in ms
 * @param {number} [lastChange] the newest change known in ms, none by default
 * @returns {boolean} false for a hold with no `quiet`
 */
export const isQuiet = ({ quiet, since }, now, lastChange = since) => quiet !== undefined
  && now - Math.max(since, lastChange) >= quiet.minutes * MINUTE_MS;

/**
 * Why a hold is over, the words of the log's line.
 * @param {object} record the hold's record
 * @param {{now: number, isOwnerAlive: boolean, lastChange?: number}} facts `lastChange`: the newest change of its `quiet` files
 * @returns {string|null} null for one that stands
 */
export function overWhy(record, { now, isOwnerAlive, lastChange }) {
  if (record.until !== undefined && now >= record.until) return 'its time passed';
  if (!isOwnerAlive) return 'its program ended';
  return isQuiet(record, now, lastChange) ? `nothing written for ${record.quiet.minutes} minutes` : null;
}

/**
 * What the holds together ask the computer for.
 * @param {object[]} records
 * @returns {{screen: boolean, strict: boolean}|null} null for no hold, so nothing to keep it awake for
 */
export const wantOf = (records) => (records.length === 0 ? null : {
  screen: records.some(({ screen }) => screen === true), strict: records.some(({ strict }) => strict === true),
});

/** A time as a person reads it here, `Dec 31, 1:03 PM`. */
const timeText = (ms) => {
  const at = new Date(ms);
  const hour = at.getHours();
  return `${MONTHS[at.getMonth()]} ${at.getDate()}, ${hour % 12 || 12}:${pad(at.getMinutes())} ${hour < 12 ? 'AM' : 'PM'}`;
};

/** One hold's two lines: what holds, with the chat's name where it is a chat's, then since when and how it ends. */
const holdLines = ({
  what, owner, since, until, quiet, screen,
}, names) => {
  const pid = runPid(owner);
  const ends = [
    'ends when let go',
    until === undefined ? null : `at ${timeText(until)}`,
    quiet === undefined ? null : `after ${quiet.minutes} minutes with nothing written`,
    `or with process ${pid}`,
  ].filter((part) => part !== null);
  return [
    `  ${wordsOf(what).join(' ')}${names[pid] ? `: "${names[pid]}"` : ''}`,
    `    since ${timeText(since)}${screen ? ', screen on' : ''}; ${ends.join(', ')}`,
  ];
};

/**
 * The list's own lines: how many hold the computer awake, or that nothing holds them, why, and what holds them again,
 * then each hold, the oldest first.
 * @param {{records: object[], state: object|null, isManagerAlive: boolean, names?: Object<string, string|null>}} list
 *   `state` the manager's record, its `fault` null while it holds; `names` each chat's name by its process id
 * @returns {string[]}
 */
export function awakeLines({
  records, state, isManagerAlive, names = {},
}) {
  if (records.length === 0) return ['No program asked workkit to keep this computer awake.'];
  const why = isManagerAlive
    ? state?.fault && `${state.fault}. It is tried again every minute.`
    : 'the manager is not running. The next program that asks starts it again.';
  const head = why
    ? `${records.length} on the list, but nothing holds them: ${why}`
    : `Kept awake, ${wantOf(records).screen ? 'screen on' : 'the screen may sleep'}, by ${records.length}:`;
  const oldestFirst = [...records].sort((a, b) => a.since - b.since);
  return [head, ...oldestFirst.flatMap((record) => holdLines(record, names))];
}
