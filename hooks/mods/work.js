/**
 * hooks/mods/work.js: the work folders' rules, pure: a work name and its refusal, a work folder's
 * path, its files, its label and the work a path names, the work marker's text and its reader, who holds each
 * folder, the repo's work folders from what its state folder holds and each one's line, a folder's
 * emptiness, the order a start's take goes in, every work request's decision and what it reads
 * (workStep, workReads), a folder's first `## Active` line, and the lines the hooks and the verbs say
 * (docs/hooks.md § workflow:work).
 */

import { PLAN_NAME, planOf } from './batch.js';
import { sessionKey } from './markers.js';
import { SESSION_NAME, STATE_DIR } from './settings.js';
import { contentLineCount, isTempName, rowsOf } from './text.js';

// One to three lowercase words of letters and digits, joined by `-`.
const WORK_NAME = /^[a-z0-9]+(?:-[a-z0-9]+){0,2}$/;

// The age past which a held marker holds nothing: its chat is gone, so its folder is released (holdersOf).
const HOLD_MS = 86400000;

/** The age past which a live chat writes its held marker again: an hour, well inside HOLD_MS and the 7-day marker sweep. */
export const KEEP_MS = 3600000;

// The files the file browsers leave in a folder, which hold nothing of the work.
const BROWSER_FILES = new Set(['.DS_Store', 'Thumbs.db']);

/** The order a chat holding no work folder is given, in every line that names it: show, take one that fits or start one, say which. */
export const FOLDER_FIX = 'run workkit work show, take a released folder whose Active line fits the work (workkit work take <work>), else start one (workkit work new <work>), asking the owner nothing, then tell the owner in one line which folder this chat holds';

/** The line every batch verb refuses with, and each prompt carries, while the chat holds no work folder. */
export const NO_FOLDER = `this chat holds no work folder; ${FOLDER_FIX}`;

/** The owner line at a chat's first message while it holds no work folder. */
export const NONE_OWNER_LINE = 'workkit: this chat holds no work folder yet; its first edit or new issue takes a released one that fits or starts one, and says which';

/**
 * The owner line at a chat's first message while it holds a work folder.
 * @param {string} label the folder's label (workLabel)
 * @returns {string}
 */
export const holdsOwnerLine = (label) => `workkit: this chat holds the work folder ${label}. Say "continue" to resume its queue`;

/**
 * Why a work name is refused, or null for one the rule takes: one to three lowercase words of
 * letters and digits joined by `-`.
 * @param {string} name
 * @returns {string|null}
 */
export function workNameRefusal(name) {
  if (!WORK_NAME.test(String(name))) return `a work name is one to three lowercase words of letters and digits joined by -, such as harness or newsletter-images; ${name} is not`;
  return null;
}

/**
 * A work folder's path: `<root>/.workkit/state/<name>`.
 * @param {string} root the repo root
 * @param {string} name the work name
 * @returns {string}
 */
export const workFolder = (root, name) => `${root}/${STATE_DIR}/${name}`;

/**
 * A work folder's session queue file.
 * @param {string} folder the work folder, absolute
 * @returns {string}
 */
export const sessionFileOf = (folder) => `${folder}/${SESSION_NAME}`;

/**
 * A work folder's work name: its last part.
 * @param {string} folder the work folder
 * @returns {string}
 */
export const workOf = (folder) => folder.split('/').at(-1);

/**
 * A work folder's repo root: the folder less its `/.workkit/state/<name>`.
 * @param {string} folder the work folder (workFolder)
 * @returns {string}
 */
export const rootOfFolder = (folder) => folder.slice(0, folder.lastIndexOf(`/${STATE_DIR}/`));

/**
 * A work folder as a line names it: its work name, and `in <its repo's folder name>` when that repo is not <root>'s.
 * @param {string} folder the work folder (workFolder)
 * @param {string} root the repo root the chat works in
 * @returns {string}
 */
export function workLabel(folder, root) {
  const folderRoot = rootOfFolder(folder);
  return folderRoot === root ? workOf(folder) : `${workOf(folder)} in ${folderRoot.split('/').at(-1)}`;
}

/**
 * The work folder and file a path names, `.workkit/state/<work>/<file>` at its end, the work a name the
 * rule takes; null for any other path.
 * @param {string} path a path, absolute or from the repo root, in forward slashes
 * @returns {{folder: string, work: string, name: string}|null} `folder` as the path spells it
 */
export function workFileOf(path) {
  const [, folder, work, name] = /^(.*?(?:^|\/)\.workkit\/state\/([^/]+))\/([^/]+)$/.exec(String(path)) ?? [];
  return folder && workNameRefusal(work) === null ? { folder, work, name } : null;
}

/**
 * The work marker's text: one JSON line naming the folder and whether the chat holds it. A fork whose first start took
 * none has one naming no folder, so a later start is never taken for the first.
 * @param {{folder: string|null, held: boolean}} marker `folder` null only while not held
 * @returns {string}
 */
export const workMarkerText = ({ folder, held }) => `${JSON.stringify({ folder, held })}\n`;

/**
 * A work marker's text read, or null for no text, text that does not parse, or one whose `folder` is
 * no non-empty string (null while not held) or whose `held` is no boolean.
 * @param {string|null|undefined} text
 * @returns {{folder: string|null, held: boolean}|null}
 */
export function workMarkerOf(text) {
  let marker;
  try {
    marker = JSON.parse(text ?? '');
  } catch {
    return null;
  }
  if (typeof marker?.held !== 'boolean') return null;
  if (marker.folder === null ? marker.held : typeof marker.folder !== 'string' || marker.folder === '') return null;
  return { folder: marker.folder, held: marker.held };
}

/**
 * The folder a marker's text names while the chat holds it, else null.
 * @param {string|null|undefined} text
 * @returns {string|null}
 */
export function workFolderOf(text) {
  const marker = workMarkerOf(text);
  return marker?.held ? marker.folder : null;
}

/**
 * Who holds each folder: the key of the one marker naming it held, last written within HOLD_MS of <now>; an
 * older one's chat is gone, so its folder is released.
 * @param {Array<{key: string, text: string|null, mtimeMs: number|null}>} markers every work marker, by its file
 *   name (sessionKey), with its last write, null for one gone before its stat
 * @param {number} now the clock, in milliseconds
 * @returns {Map<string, string>} folder to key
 */
export function holdersOf(markers, now) {
  const holders = new Map();
  for (const { key, text, mtimeMs } of markers) {
    const marker = workMarkerOf(text);
    if (marker?.held && typeof mtimeMs === 'number' && now - mtimeMs <= HOLD_MS) holders.set(marker.folder, key);
  }
  return holders;
}

/**
 * The repo's work folders in name order, from what its state folder holds: each entry whose name the rule
 * takes and whose session.md reads (a work folder holds one), with its folder, the key of the chat holding
 * it (null: released) and its first `## Active` line. The caller reads; this decides.
 * @param {string} root the repo root
 * @param {Array<{name: string, text: string|null}>} entries each name in the state folder, with the text of
 *   `<name>/session.md`, null where there is none
 * @param {Map<string, string>} holders holdersOf's
 * @returns {Array<{work: string, folder: string, holder: string|null, active: string|null}>}
 */
export function workFoldersFrom(root, entries, holders) {
  return entries
    .filter(({ name, text }) => text !== null && workNameRefusal(name) === null)
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .map(({ name, text }) => {
      const folder = workFolder(root, name);
      return {
        work: name, folder, holder: holders.get(folder) ?? null, active: activeLine(text),
      };
    });
}

/**
 * A work folder's line, as `workkit work show` and a start holding none list it: `<work> [<holder>]: <its first
 * ## Active line>`, the holder `held by this chat`, `held by another chat` or `released`.
 * @param {{work: string, holder: string|null, active: string|null}} entry workFoldersFrom's
 * @param {string|null} key this chat's session key, null where no folder can be this chat's
 * @returns {string}
 */
export function folderLine({ work, holder, active }, key) {
  let state = 'released';
  if (holder !== null) state = holder === key ? 'held by this chat' : 'held by another chat';
  return `${work} [${state}]: ${active ?? 'nothing active'}`;
}

// Whether one file of a folder holds nothing: a file browser's file or a plan write's leftover temp file (no write is
// in flight under the plan lock), whatever it holds; a session.md with no content line, a plan with no batch, any
// other file at zero bytes; a file that cannot be read, or a plan that does not parse, holds something.
const fileEmpty = ({ name, text }) => {
  if (BROWSER_FILES.has(name) || isTempName(name, PLAN_NAME)) return true;
  if (typeof text !== 'string') return false;
  if (name === SESSION_NAME) return contentLineCount(text) === 0;
  if (name !== PLAN_NAME) return text === '';
  try {
    return planOf(text).batches.length === 0;
  } catch {
    return false;
  }
};

/**
 * Whether a released folder holding these entries may be deleted: no subfolder, and every file empty.
 * @param {Array<{name: string, text: string|null, dir: boolean}>} files the folder's entries, `text` null for a folder or a file that cannot be read
 * @returns {boolean}
 */
export const folderEmpty = (files) => files.every((file) => !file.dir && fileEmpty(file));

/**
 * The folder a start takes, in order: the one the previous session's marker names after a `/clear` or in a
 * fork's first start (carried, previousOf), else the one the chat's own marker names, each only when it is in
 * <folders> and no other chat holds it; else none, since any other folder may be another chat's.
 * @param {{carried: string|null, own: {folder: string|null, held: boolean}|null, folders: Array<{folder: string, holder: string|null}>}} facts
 *   `carried` and `own` null for a marker another chat's came after (lastMarkerAt); `folders` those of every repo the
 *   take reads (workReads), `holder` another chat's key, null for a folder no other chat holds
 * @returns {{folder: string|null}}
 */
export function takeOrder({ carried, own, folders }) {
  const free = (folder) => folders.some((entry) => entry.folder === folder && entry.holder === null);
  return { folder: [carried, own?.folder].find(free) ?? null };
}

// A session's marker among every marker read, by its id or its key (sessionKey), or null.
const markerAt = (markers, session) => workMarkerOf(markers.find(({ key }) => key === sessionKey(session))?.text);

// A session's marker while it is the last one written of all that name its folder, the held one at the same moment;
// else null. So a folder another chat took stays that chat's, whichever starts first, for as long as its marker names
// it: once that chat took another folder, the chat that lost this one gets it back at its next start.
const lastMarkerAt = (markers, session) => {
  const mine = markers.find(({ key }) => key === sessionKey(session));
  const marker = workMarkerOf(mine?.text);
  if (!marker) return null;
  const passed = markers.some((each) => {
    const other = workMarkerOf(each.text);
    if (each === mine || other?.folder !== marker.folder) return false;
    return each.mtimeMs > mine.mtimeMs || (each.mtimeMs === mine.mtimeMs && other.held);
  });
  return passed ? null : marker;
};

// The session whose folder a start carries: the one a `/clear` cleared, else, while the chat has no marker of its
// own, the one it was forked from, so a fork's later start never pulls the folder back; null for none.
const previousOf = ({ previous = null, forkedFrom = null }, own) => previous ?? (own ? null : forkedFrom);

/**
 * What a work request reads besides every work marker and the clock: the repos whose state folders it judges by,
 * and the folder whose entries a release judges empty. A start reads the repo of the folder the chat's own marker
 * names, held or released, and that of the folder the previous session's marker names (previousOf); `take` and `new`
 * the cwd's; `keep` and `end` none. `end`, `take` and `new` release the folder the chat holds; a start deletes nothing.
 * @param {{op: string, root?: string, session: string, previous?: string|null, forkedFrom?: string|null}} request workStep's
 * @param {Array<{key: string, text: string|null}>} markers every work marker
 * @returns {{roots: string[], folder: string|null}}
 */
export function workReads(request, markers) {
  const { op, root, session } = request;
  const own = markerAt(markers, session);
  const previous = previousOf(request, own);
  const carried = previous ? markerAt(markers, previous)?.folder : null;
  const verb = op === 'take' || op === 'new';
  const named = op === 'start' ? [...new Set([own?.folder, carried].filter(Boolean).map(rootOfFolder))] : [];
  return { roots: verb ? [root] : named, folder: (verb || op === 'end') && own?.held ? own.folder : null };
}

// The marker writes that leave <key> holding <folder>: every other marker naming it held turned `held: false`
// (a dead chat's, the previous session's, or the chat it is taken from), then <key>'s own held.
const holding = (markers, key, folder) => [
  ...markers.filter((each) => each.key !== key && workMarkerOf(each.text)?.held && workMarkerOf(each.text).folder === folder)
    .map((each) => ({ key: each.key, marker: { folder, held: false } })),
  { key, marker: { folder, held: true } },
];

// The writes whose marker text differs from what was read; given the clock, a held one whose marker was last written
// over KEEP_MS ago too, so a start retaking a stale hold leaves it live.
const changed = (markers, writes, now = null) => writes.filter(({ key, marker }) => {
  const read = markers.find((each) => each.key === key);
  if (read?.text !== workMarkerText(marker)) return true;
  return now !== null && marker.held && (typeof read.mtimeMs !== 'number' || now - read.mtimeMs > KEEP_MS);
});

/**
 * One work request decided, the caller reading first (workReads) and writing after, under the plan lock. `start` takes
 * a folder (takeOrder), its marker written when changed or over KEEP_MS old, or turns the one it held `held: false`;
 * a fork's that takes none is marked as started (workMarkerText). `keep` writes the held marker again; `end` releases it,
 * deleting it when empty (folderEmpty), never at a `/clear`; `take` and `new` hold <work>, `new` seeding it, after the held one's release. A take leaves no other holder.
 * @param {{op: string, root?: string, session: string, previous?: string|null, forkedFrom?: string|null, clear?: boolean, work?: string}} request `op`
 *   start, keep, end, take or new; `root` the repo `take` and `new` act in, read by no other op; `previous` the session a `/clear` cleared; `forkedFrom` the one it was forked from
 * @param {{now: number, markers: object[], states: object, entries: object[]|null}} read `markers` every work marker
 *   (holdersOf's); `states` each workReads root that opted in to its state folder's entries (each name with its
 *   session.md text, null for none); `entries` those of workReads' folder (folderEmpty's), null for no folder
 * @returns {{answer: object, writes: object[], drop: string|null, seed: string|null}} `writes` each `{ key, marker }` to write whole; `drop` a folder to delete; `seed` one to make, its session.md seeded
 */
export function workStep(request, {
  now, markers, states, entries,
}) {
  const {
    op, root, session, forkedFrom = null, clear = false, work = null,
  } = request;
  const key = sessionKey(session);
  const own = markerAt(markers, session);
  const previous = previousOf(request, own);
  const none = { writes: [], drop: null, seed: null };
  if (op === 'keep') return { ...none, answer: { kept: Boolean(own?.held) }, writes: own?.held ? [{ key, marker: own }] : [] };
  const unheld = own?.held ? [{ key, marker: { folder: own.folder, held: false } }] : [];
  const release = own?.held ? { folder: own.folder, deleted: !clear && entries !== null && folderEmpty(entries) } : null;
  const drop = release?.deleted ? release.folder : null;
  if (op === 'end') return { ...none, answer: { answer: release }, writes: unheld, drop };
  const cleared = previous ? sessionKey(previous) : null;
  const holders = holdersOf(markers, now);
  const folders = Object.entries(states).flatMap(([at, names]) => workFoldersFrom(at, names, holders));
  if (op === 'start') {
    const free = folders.map(({ folder, holder }) => ({ folder, holder: holder === key || holder === cleared ? null : holder }));
    const order = takeOrder({
      carried: previous ? lastMarkerAt(markers, previous)?.folder ?? null : null, own: lastMarkerAt(markers, session), folders: free,
    });
    const left = forkedFrom && !own ? [{ key, marker: { folder: null, held: false } }] : unheld;
    return { ...none, answer: order, writes: order.folder ? changed(markers, holding(markers, key, order.folder), now) : changed(markers, left) };
  }
  if (op === 'take') {
    const entry = folders.find((each) => each.work === work && rootOfFolder(each.folder) === root);
    if (!entry) return { ...none, answer: { absent: true } };
    if (own?.held && own.folder === entry.folder) return { ...none, answer: { folder: entry.folder, already: true } };
    return {
      answer: { folder: entry.folder, from: entry.holder, released: release }, writes: changed(markers, holding(markers, key, entry.folder)), drop, seed: null,
    };
  }
  if (op !== 'new') throw new Error(`workStep: no op ${op}; start, keep, end, take and new are the ops`);
  const folder = workFolder(root, work);
  if ((states[root] ?? []).some((each) => each.name === work && each.text !== null)) {
    return { ...none, answer: { exists: folder } };
  }
  return {
    answer: { folder, released: release }, writes: changed(markers, holding(markers, key, folder)), drop, seed: folder,
  };
}

/**
 * A session.md's first content line under `## Active`, its bullet mark cut; null for none.
 * @param {string|null} text
 * @returns {string|null}
 */
export function activeLine(text) {
  let inActive = false;
  for (const row of rowsOf(text ?? '')) {
    if (/^##\s/.test(row)) inActive = /^##\s+Active\s*$/.test(row);
    else if (inActive && contentLineCount(row) === 1) return row.trim().replace(/^[-*]\s+/, '');
  }
  return null;
}
