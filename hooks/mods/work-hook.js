/**
 * hooks/mods/work-hook.js: workflow:work's gatherers around the work folders' rules (work.js): a
 * start's take, run before any other of its steps; the prompt's line while the chat
 * holds no folder, and its marker kept once it is an hour old; the session end's release; each handed to
 * the feed program (workflow/work/feed.js), which takes the plan lock, through the feed run workflow:batch
 * shares (runFeed). Beside them, the folder a session holds in any opted-in repo and the repo its lines come from (workFolderAt), who holds each folder and what a
 * start says of them, read here, and the session a `/clear` follows, kept in this module's memory (startFollows).
 * It writes no marker itself.
 */

import { rootOptedIn } from './gate.js';
import { engineDirOf, userDirOf } from './log.js';
import {
  isSessionKey, sessionKey, workMarkerDir, workMarkerPath,
} from './markers.js';
import { STATE_DIR } from './settings.js';
import { lastErrLine } from './text.js';
import {
  KEEP_MS, NO_FOLDER, holdersOf, rootOfFolder, sessionFileOf, workFolder, workFoldersFrom, workLabel, workMarkerOf,
} from './work.js';

/** The time a program run behind a line of the prompt has, in milliseconds: the work, batch and next lines'. */
export const LINE_RUN_MS = 8000;

// The session id of the last opening or prompt this module served, in any folder (startFollows): what a `/clear`'s start
// follows. A reload of the module forgets it until the next prompt.
let lastSession = null;

/**
 * A hook's feed program run once with one request: its answer; or null after one owner line,
 * `<hook>: <undone> (<why>)`, for a run that exits non-zero, cannot start, answers no JSON or passes <timeoutMs>.
 * @param {object} io the engine calls (`ioOf`)
 * @param {object} env the variables the module read
 * @param {{hook: string, script: string, request: object, cwd: string, timeoutMs: number, undone: string}} run
 *   `script` the feed program's path under the engine folder (engineDirOf), `undone` what its failure leaves undone
 * @returns {Promise<object|null>}
 */
export async function runFeed(io, env, {
  hook, script, request, cwd, timeoutMs, undone,
}) {
  const ran = await io.run(['node', `${engineDirOf(env, io.pluginRoot)}/${script}`, JSON.stringify(request)], { cwd, timeoutMs });
  if (ran.exitCode !== 0) {
    io.log(`${hook}: ${undone} (${lastErrLine(ran.stderr, `the feed program exited ${ran.exitCode}`)})`);
    return null;
  }
  try {
    return JSON.parse(ran.stdout);
  } catch {
    io.log(`${hook}: ${undone} (the feed program answered no JSON)`);
    return null;
  }
}

// The work feed program run from the held folder's repo, or, for a start, which names none, the session's project root,
// within LINE_RUN_MS (runFeed).
const feed = async (io, env, request, undone) => runFeed(io, env, {
  hook: 'workflow:work', script: 'work/feed.js', request, cwd: request.root ?? await io.sessionRoot(), timeoutMs: LINE_RUN_MS, undone,
});

// The session's marker, read (workMarkerOf), with its path.
async function ownMarker(io, env, session) {
  const path = workMarkerPath(session, userDirOf(env));
  return { path, marker: workMarkerOf(await io.read(path)) };
}

/**
 * The work folder the session holds and the repo its lines come from (docs/hooks.md § workflow:work, the gate): the
 * folder, in whichever repo, when that repo opted in (heldRoot), with that repo; else no folder and <root>. A folder
 * whose repo has not opted in, or no session, is no folder.
 * @param {{read: function}} io the engine calls (`ioOf`), or a guard's facts
 * @param {object} env the variables the module read
 * @param {string|null|undefined} session the session id
 * @param {string|null} [root] the session's opted-in project root (batchRoot), null where it has not opted in
 * @returns {Promise<{folder: string|null, root: string|null}>} `root` null: no line
 */
export async function workFolderAt(io, env, session, root = null) {
  const held = session ? await heldRoot(io, env, session) : null;
  return held?.root ? { folder: held.folder, root: held.root } : { folder: null, root };
}

/**
 * Who holds each folder, from every work marker on the machine and its last write (holdersOf).
 * @param {{list: function, read: function, stat: function, now: function}} io the engine calls, or a guard's facts
 * @param {string} home the machine folder (userDirOf in log.js)
 * @returns {Promise<Map<string, string>>} folder to the holding session's key
 */
export async function workHolders(io, home) {
  const dir = workMarkerDir(home);
  const keys = (await io.list(dir)).filter(isSessionKey);
  const markers = await Promise.all(keys.map(async (key) => ({
    key, text: await io.read(`${dir}/${key}`), mtimeMs: (await io.stat(`${dir}/${key}`))?.mtimeMs ?? null,
  })));
  return holdersOf(markers, await io.now());
}

/**
 * What a start says of the work folders of a chat holding none (workFolderAt), read after the take: the
 * folder it held that another chat holds now (its label, workLabel), and every work folder of <root>'s repo
 * (workFoldersFrom), none of them this chat's.
 * @param {{list: function, read: function, stat: function, now: function}} io the engine calls (`ioOf`)
 * @param {object} env the variables the module read
 * @param {string|null|undefined} session the session id
 * @param {string} root the repo root
 * @returns {Promise<{takenBy: {work: string, holder: string}|null, folders: Array<{work: string, folder: string, holder: string|null, active: string|null}>}>}
 */
export async function workFoldersAt(io, env, session, root) {
  const { marker } = session ? await ownMarker(io, env, session) : { marker: null };
  const holders = await workHolders(io, userDirOf(env));
  const names = await io.list(`${root}/${STATE_DIR}`);
  const entries = await Promise.all(names.map(async (name) => ({ name, text: await io.read(sessionFileOf(workFolder(root, name))) })));
  const key = session ? sessionKey(session) : null;
  const holder = marker ? holders.get(marker.folder) : undefined;
  return { takenBy: holder && holder !== key ? { work: workLabel(marker.folder, root), holder } : null, folders: workFoldersFrom(root, entries, holders) };
}

/**
 * The session a chat's opening follows: at a `/clear` the one this module last served, whose marker names the folder the
 * new session carries; null at any other. A `/clear`'s own session counts as served only from its first message, so a
 * second `/clear` right behind it still finds that folder.
 * @param {object} e the SessionStart input, its `session_id` and `source`
 * @returns {string|null}
 */
export function startFollows(e) {
  if (e.source === 'clear') return lastSession;
  lastSession = e.session_id ?? null;
  return null;
}

/**
 * The take of a start, before every other of its steps: the feed program's `start`, handed the session it follows
 * (startFollows), the chat's transcript, which names the chat a fork came from, and the moment of the opening. It runs
 * only when the chat's own marker or that previous session's is there, or its source is one a fork's first start has,
 * since no other start can take a folder.
 * @param {object} io the engine calls register.js hands over (`ioOf`)
 * @param {object} env the variables the module read
 * @param {object} e the start's event (waitingStart in start.js), its `session_id`, `source`, `transcript_path`, `previous` and `at`
 * @returns {Promise<boolean>} whether the take ran, a failed run's owner line said; every later read reads the marker
 */
export async function workStartGather(io, env, e) {
  if (!e.session_id) return false;
  if (!['resume', 'fork'].includes(e.source) && !(await anyMarker(io, env, [e.session_id, e.previous]))) return false;
  await feed(io, env, {
    op: 'start', session: e.session_id, previous: e.previous, transcript: e.transcript_path ?? null, at: e.at,
  }, 'no work folder was taken');
  return true;
}

// Whether the marker of any of <sessions> (null ones passed over) reads (workMarkerOf).
async function anyMarker(io, env, sessions) {
  const read = await Promise.all(sessions.filter(Boolean).map((session) => ownMarker(io, env, session)));
  return read.some(({ marker }) => marker !== null);
}

// The folder the session's marker holds, with the marker's path and the folder's repo root, null when that repo has
// not opted in; null when it holds none. The keep and the release follow the marker, not the cwd.
async function heldRoot(io, env, session) {
  const { path, marker } = await ownMarker(io, env, session);
  if (!marker?.held) return null;
  const root = rootOfFolder(marker.folder);
  return { path, folder: marker.folder, root: (await rootOptedIn(root, io.read)) ? root : null };
}

/**
 * A prompt: the folder the session holds and the repo its lines come from, as workFolderAt answers them, its marker
 * written again by the feed's `keep` from that folder's repo once it is past KEEP_MS old, whatever the cwd; while it
 * holds none, a folder whose repo has not opted in included, the context line saying so and naming the two verbs, in
 * an opted-in project alone. Every prompt's session is remembered for a `/clear`'s start.
 * @param {object} io the engine calls register.js hands over (`ioOf`)
 * @param {object} env the variables the module read
 * @param {string|undefined} session the event's session id
 * @param {string|null} root the opted-in repo root (batchRoot), null where the project has not opted in
 * @returns {Promise<{folder: string|null, root: string|null, context: string|null}>}
 */
export async function workPromptGather(io, env, session, root) {
  lastSession = session ?? null;
  if (!session) return { folder: null, root, context: null };
  const held = await heldRoot(io, env, session);
  if (!held?.root) return { folder: null, root, context: root ? `workkit work: ${NO_FOLDER}` : null };
  const stat = await io.stat(held.path);
  if (stat && (await io.now()) - stat.mtimeMs > KEEP_MS) {
    await feed(io, env, { op: 'keep', root: held.root, session }, 'the work marker was not kept');
  }
  return { folder: held.folder, root: held.root, context: null };
}

/**
 * The session's end: the folder it holds released by the feed's `end` from that folder's repo, when it opted in,
 * whatever the cwd; deleted when empty, never at a `/clear`, whose next start takes the folder back.
 * @param {object} io the engine calls register.js hands over (`ioOf`)
 * @param {object} env the variables the module read
 * @param {object} e the session.end input, its `sessionId` and `reason`
 * @returns {Promise<boolean>} whether the release ran, a failed run's owner line said
 */
export async function workEndGather(io, env, e) {
  if (!e.sessionId) return false;
  const held = await heldRoot(io, env, e.sessionId);
  if (!held?.root) return false;
  await feed(io, env, {
    op: 'end', root: held.root, session: e.sessionId, clear: e.reason === 'clear',
  }, 'the work folder was not released');
  return true;
}
