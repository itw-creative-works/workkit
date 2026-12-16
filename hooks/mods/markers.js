/**
 * hooks/mods/markers.js: the files the hooks name by content: the review,
 * triage, checkpoint, suite and package markers, the one builder of the session-keyed ones (the work marker, the batch list and the crew record among them), the owner passes (findings and ship), their session read and their one writer, their owner message's stamp, an owner prompt's edits of both, a hook's marker write that says its failure, the gh shim's journals
 * and the read of what a call changed in them, a file's age, and
 * the folder Git Bash means by a path the shell spelled, which the module's
 * variables and the guard facts go through, the home variables that rule
 * cannot read, and the session's PATH with the
 * git shim's folder first. Writers and readers name each
 * file through the one derivation, so the two sides never drift apart.
 */

import { userDirOf } from './log.js';
import { PASSES, grantText, nextStamp, passText } from './owner-pass.js';

/**
 * The SHA-1 of a text, as lowercase hex: the one digest every marker and cache
 * name goes through.
 * @param {string} text the text
 * @returns {Promise<string>}
 */
export async function sha1Hex(text) {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Whether a path starts at a drive: a drive letter, a colon and a slash of
 * either kind (`D:\`, `D:/`), a Windows absolute path.
 * @param {string} path the path
 * @returns {boolean}
 */
export const driveRooted = (path) => /^[A-Za-z]:[\\/]/.test(path);

/**
 * Whether a path is absolute: a leading `/`, or a drive letter, a colon and a
 * slash of either kind (`driveRooted`).
 * @param {string} path the path
 * @returns {boolean}
 */
export const absolutePath = (path) => path.startsWith('/') || driveRooted(path);

/**
 * Whether the kit runs on Windows: its folder starts with a drive letter, the
 * one signal the module has.
 * @param {string} kit the plugin's root folder
 * @returns {boolean}
 */
export const windowsKit = (kit) => driveRooted(kit);

/**
 * The folder Git Bash means by a path, as the module can open it. Off Windows
 * the path as given. On Windows Git Bash mounts `/tmp` on the Windows temp
 * folder (the first native TMP or TEMP, else `%LOCALAPPDATA%\Temp`) and reads
 * `/c/x` as `C:/x`; a native path is as given. A Windows answer is in forward
 * slashes, trailing slash trimmed.
 * @param {string} given the path as the shell spelled it
 * @param {{TMP?: string, TEMP?: string, LOCALAPPDATA?: string}} env each unset when absent
 * @param {string} platform `win32` on Windows
 * @returns {string}
 */
export function shellDirOf(given, { TMP, TEMP, LOCALAPPDATA }, platform) {
  if (platform !== 'win32') return given;
  const slashed = given.replace(/\\/g, '/');
  const winTemp = [TMP, TEMP].find((dir) => dir && !dir.startsWith('/')) || (LOCALAPPDATA && `${LOCALAPPDATA}/Temp`);
  const mounted = (slashed === '/tmp' || slashed.startsWith('/tmp/')) && winTemp
    ? `${winTemp.replace(/\\/g, '/').replace(/\/+$/, '')}${slashed.slice('/tmp'.length)}`
    : slashed.replace(/^\/([A-Za-z])(\/|$)/, (_, drive) => `${drive.toUpperCase()}:/`);
  return mounted.replace(/([^:/])\/+$/, '$1');
}

/**
 * The temp folder the module keeps per-session files under: shellDirOf over
 * `${TMPDIR:-/tmp}`.
 * A program outside the kit loads this export by path (docs/hooks.md § The hooks module): its file, name and form are a contract.
 * @param {{TMPDIR?: string, TMP?: string, TEMP?: string, LOCALAPPDATA?: string}} env each unset when absent
 * @param {string} platform `win32` on Windows
 * @returns {string}
 */
export const tempDirOf = (env, platform) => shellDirOf(env.TMPDIR || '/tmp', env, platform);

/**
 * The session's PATH with the shim folder first: the PATH as given when its
 * first entry already is the folder, else the folder, the platform's
 * separator and the PATH. On Windows the folder is in its native form
 * (backslashes) and the separator is `;`.
 * @param {string|undefined} current the session's PATH, unset when absent
 * @param {string} shimDir the shim folder
 * @param {string} platform `win32` on Windows
 * @returns {string}
 */
export function sessionPath(current, shimDir, platform) {
  const win = platform === 'win32';
  const sep = win ? ';' : ':';
  const dir = win ? shimDir.replace(/\//g, '\\') : shimDir;
  if (!current) return dir;
  return current.split(sep)[0] === dir ? current : `${dir}${sep}${current}`;
}

// The home variables the shell may spell, each read as the folder Git Bash means by it.
const HOME_VARS = ['WORKKIT_USER_DIR', 'WORKKIT_CLAUDE_HOME', 'HOME'];

/**
 * The variables with every folder the shell spelled translated (shellDirOf):
 * TMPDIR, `/tmp` when unset, and each HOME_VARS name where set.
 * @param {object} env the variables as read
 * @param {string} platform `win32` on Windows
 * @returns {object}
 */
export function shellEnvOf(env, platform) {
  const out = { ...env, TMPDIR: tempDirOf(env, platform) };
  for (const name of HOME_VARS) {
    if (env[name]) out[name] = shellDirOf(env[name], env, platform);
  }
  return out;
}

/**
 * The HOME_VARS set to a path only Git Bash can read, on Windows: a shellDirOf
 * answer starting with one `/` (two is UNC), such as `/cygdrive/c/x`, or
 * `shellRoot` or a folder in it (slashes, a closing slash and case ignored).
 * None off Windows. `spelled` is Git Bash's spelling: the value as given for
 * the first, `/` and the part after the root (`/` for the root) for the rest.
 * @param {object} env the variables as read
 * @param {string} platform `win32` on Windows
 * @param {string} [shellRoot] the Windows folder Git Bash's `/` is, none when ''
 * @returns {{name: string, spelled: string}[]} in HOME_VARS order
 */
export function shellOnlyHomes(env, platform, shellRoot = '') {
  if (platform !== 'win32') return [];
  const folded = (path) => path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const root = folded(shellRoot);
  return HOME_VARS.flatMap((name) => {
    if (!env[name]) return [];
    const dir = shellDirOf(env[name], env, platform);
    if (/^\/(?!\/)/.test(dir)) return [{ name, spelled: env[name] }];
    if (root === '') return [];
    if (folded(dir) === root) return [{ name, spelled: '/' }];
    // folded keeps every character but a closing slash, so the root's length cuts dir too.
    return folded(dir).startsWith(`${root}/`) ? [{ name, spelled: `/${dir.slice(root.length + 1)}` }] : [];
  });
}

// The folder every marker lives under.
export const markersDir = (home) => `${home}/markers`;

/**
 * The marker file `<home>/markers/<dir>` holds for `anchor`, keyed by its
 * SHA-1: the one marker path every writer and reader names.
 * @param {string} dir the marker folder's name (`claude-review-marker`)
 * @param {string} anchor what the marker is for, a repo root as a rule
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {Promise<string>}
 */
export async function markerPath(dir, anchor, home) {
  return `${markersDir(home)}/${dir}/${await sha1Hex(anchor)}`;
}

/**
 * The marker file `<home>/markers/<dir>` holds for a session, keyed by the id
 * itself (sessionKey), not a digest, so a harness finds it by name: the one
 * builder every session-keyed marker goes through.
 * @param {string} dir the marker folder's name (`claude-work`)
 * @param {string} sessionId the session id (CLAUDE_CODE_SESSION_ID)
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {string}
 */
export const sessionMarkerPath = (dir, sessionId, home) => `${markersDir(home)}/${dir}/${sessionKey(sessionId)}`;

// Each marker the hooks and the marker scripts share, by its folder's name.
export const reviewMarkerPath = (root, home) => markerPath('claude-review-marker', root, home);

/**
 * The time in milliseconds of the last full-panel review a review marker's
 * text holds (`workkit review mark full`): its one line trimmed, a whole number.
 * @param {string|null} text the review marker's text, null where there is none
 * @returns {number|null} null for no text or any other text
 */
export function reviewFullMs(text) {
  const line = (text ?? '').trim();
  return /^[0-9]+$/.test(line) ? Number(line) : null;
}

export const triageMarkerPath = (anchor, home) => markerPath('claude-triage-marker', anchor, home);
/** The triage marker's age in seconds up to which a triage run is going. */
export const TRIAGE_MAX_AGE_S = 1800;

// The work markers' folder name, under the markers folder.
const WORK_MARKER_DIR = 'claude-work';

/**
 * The folder every work marker lives in, one file per session (workMarkerPath).
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {string}
 */
export const workMarkerDir = (home) => `${markersDir(home)}/${WORK_MARKER_DIR}`;

/**
 * The work marker of a session (sessionMarkerPath): one JSON line naming the work folder the chat
 * holds or held (workMarkerText in work.js), where every hook and `workkit batch` find its folder.
 * @param {string} sessionId the session id (CLAUDE_CODE_SESSION_ID)
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {string}
 */
export const workMarkerPath = (sessionId, home) => sessionMarkerPath(WORK_MARKER_DIR, sessionId, home);

/**
 * The marker holding a session's batch list, the batches its last `workkit batch show` printed
 * (listOf in batch.js), which every batch number the session gives is read from (sessionMarkerPath).
 * @param {string|null} sessionId the session id (CLAUDE_CODE_SESSION_ID), null outside a session: one
 *   shared file, `terminal`
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {string}
 */
export const batchListPath = (sessionId, home) => sessionMarkerPath('claude-batch-list', sessionId || 'terminal', home);

// The crew record's folder name, under the markers folder.
const CREW_RECORD_DIR = 'claude-crew-record';

/**
 * The folder every crew record lives in, one file per session (crewRecordPath):
 * the folder the tower lists the machine's live sessions from.
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {string}
 */
export const crewRecordDir = (home) => `${markersDir(home)}/${CREW_RECORD_DIR}`;

/**
 * The crew record of a session (sessionMarkerPath): the one JSON line the
 * workflow:crew hook writes (crewRecordText in crew.js) and the tower lists
 * the machine's live sessions from.
 * @param {string} sessionId the session id (CLAUDE_CODE_SESSION_ID)
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {string}
 */
export const crewRecordPath = (sessionId, home) => sessionMarkerPath(CREW_RECORD_DIR, sessionId, home);

/**
 * The refresh marker of a batch plan's work folder (markerPath): the time in
 * milliseconds the workflow:batch hook last started the feed program's `start` for it.
 * @param {string} folder the plan's work folder
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {Promise<string>}
 */
export const batchFreshPath = (folder, home) => markerPath('claude-batch-fresh', folder, home);

/**
 * The change tracker's marker of a repo root (markerPath): the fingerprint of
 * the last tree docs:change-tracker nagged about there, one hex line.
 * @param {string} root the repo root
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {Promise<string>}
 */
export const changeTrackerPath = (root, home) => markerPath('claude-change-tracker', root, home);

/**
 * The file safety:owner-pass holds a session's pass in (PASSES in
 * owner-pass.js), `markers/claude-<pass>-pass/<session>` (sessionMarkerPath).
 * @param {string} pass the pass (`findings`, `ship`, `repos`)
 * @param {string} sessionId the session id (CLAUDE_CODE_SESSION_ID)
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {string}
 */
export const passPath = (pass, sessionId, home) => sessionMarkerPath(`claude-${pass}-pass`, sessionId, home);

// The session's file `pathOf(session, home)` names, for the session in CLAUDE_CODE_SESSION_ID under
// the machine folder the variables name; null with no session id.
const sessionFileOf = (env, pathOf) => (env.CLAUDE_CODE_SESSION_ID ? pathOf(env.CLAUDE_CODE_SESSION_ID, userDirOf(env)) : null);

// The text at a session file's path through the facts' read; null for no path, which reads nothing.
const sessionRead = (facts, path) => (path ? facts.read(path) : null);

/**
 * The pass file of the session in CLAUDE_CODE_SESSION_ID, under the machine
 * folder the variables name; null with no session id.
 * @param {string} pass the pass (`findings`, `ship`, `repos`)
 * @param {object} env the variables as a guard reads them (guardEnv in facts.js)
 * @returns {string|null}
 */
export const sessionPassPath = (pass, env) => sessionFileOf(env, (session, home) => passPath(pass, session, home));

/**
 * The text of the pass the call's session holds (sessionPassPath); null with
 * no session id, which reads nothing, and where there is no file.
 * @param {string} pass the pass (`findings`, `ship`, `repos`)
 * @param {{env: object, read: function}} facts the call's facts (facts.js bashFacts)
 * @returns {Promise<string|null>}
 */
export const heldPass = async (pass, facts) => sessionRead(facts, sessionPassPath(pass, facts.env));

/**
 * The file safety:owner-pass stamps a session's passes in, one count per owner message
 * (nextStamp in owner-pass.js), `markers/claude-pass-stamp/<session>` (sessionMarkerPath):
 * a give-back gives nothing back once it reads a stamp other than the one the spend read.
 * @param {string} sessionId the session id (CLAUDE_CODE_SESSION_ID)
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {string}
 */
export const passStampPath = (sessionId, home) => sessionMarkerPath('claude-pass-stamp', sessionId, home);

/**
 * The pass stamp file of the session in CLAUDE_CODE_SESSION_ID (passStampPath), as
 * sessionPassPath finds a pass file; null with no session id.
 * @param {object} env the variables as a guard reads them (guardEnv in facts.js)
 * @returns {string|null}
 */
export const sessionPassStampPath = (env) => sessionFileOf(env, passStampPath);

/**
 * The stamp of the owner message whose passes the call's session holds (sessionPassStampPath);
 * null with no session id, which reads nothing, and where there is no file.
 * @param {{env: object, read: function}} facts the call's facts (facts.js bashFacts)
 * @returns {Promise<string|null>}
 */
export const heldPassStamp = async (facts) => sessionRead(facts, sessionPassStampPath(facts.env));

// <edit> as <pass> takes it: a pass that keeps no empty file (PASSES' `keepsEmpty`) answers null, no
// file, where the edit empties it; an empty one the edit leaves empty is unchanged.
const passEdit = (pass, edit) => (PASSES[pass].keepsEmpty ? edit : (held) => {
  const text = edit(held);
  return text === '' && held !== '' ? null : text;
});

/**
 * The edits an owner prompt makes, in order: the stamp one message on (nextStamp), then each pass of
 * PASSES its passText text as passEdit hands it on, null for no file there. A blocked command's grant
 * note (`said.outcome` `grant`, grantRead in triggers.js) is no owner message: its one edit is the ship
 * pass's grantText, no stamp and no other pass. The pass program (workflow/identity/pass-write.js) runs each under its file's lock.
 * @param {string} session the session id
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @param {object} said wordsIn's read of the prompt (triggers.js), `repos` the granted slugs, or grantRead's
 * @returns {Array<{path: string, edit: (held: string|null) => string|null}>}
 */
export const promptEdits = (session, home, said) => {
  if (said.outcome === 'grant') return [{ path: passPath('ship', session, home), edit: (held) => grantText(held, said) }];
  return [
    { path: passStampPath(session, home), edit: nextStamp },
    ...Object.keys(PASSES).map((pass) => ({ path: passPath(pass, session, home), edit: passEdit(pass, (held) => passText(pass, held, said)) })),
  ];
};

/**
 * The one writer a guard, the ship program and the ask change a session's pass through: the facts'
 * locked edit (editMarker in workflow/lib/lock.js) of the session's pass file. No session
 * id, no pass file (unless `create`, the ask's: the edit handed null) or an unchanged text
 * writes nothing. A pass that keeps no empty file is removed where the edit empties it (passEdit).
 * @param {string} pass the pass (`findings`, `ship`, `repos`)
 * @param {{env: object, editMarker: function}} facts the call's facts (facts.js bashFacts)
 * @param {(held: string|null) => string} edit the text edit (owner-pass.js)
 * @param {{create?: boolean}} [options]
 * @returns {Promise<{wrote: boolean, failed: string|null}>} whether it changed or removed the pass; null or why the write failed, the path in it
 */
export async function editPass(pass, facts, edit, { create = false } = {}) {
  const path = sessionPassPath(pass, facts.env);
  if (!path) return { wrote: false, failed: null };
  try {
    return { wrote: await facts.editMarker(path, passEdit(pass, edit), { create }), failed: null };
  } catch (err) {
    return { wrote: false, failed: `the ${pass} pass at ${path} could not be written (${err?.message ?? err})` };
  }
}

/**
 * A hook's marker written through `io.write`, which throws on a failure; the
 * failure is one owner line naming the hook, the marker and its path, never
 * quiet and never a throw.
 * @param {{write: function, log: function}} io the engine calls register.js hands over (`ioLoud`)
 * @param {string} hook the writing hook's name (`workflow:crew`)
 * @param {string} path the marker's path
 * @param {string} text the text to write
 * @param {string} what the marker as the owner line names it ("the session's crew record")
 * @returns {Promise<void>}
 */
export async function writeOrSay(io, hook, path, text, what) {
  try {
    await io.write(path, text);
  } catch (err) {
    io.log(`${hook}: ${what} could not be written at ${path}: ${err?.message ?? err}`);
  }
}

/**
 * Whether a triage run is going, by its marker's age: the one rule
 * safety:capture-guard and safety:script-write read.
 * @param {number|null} ageS the marker's age in seconds (triageMarkerAge), null when there is none
 * @returns {boolean}
 */
export const triageGoing = (ageS) => ageS !== null && ageS <= TRIAGE_MAX_AGE_S;

/**
 * The age in seconds of the triage marker `workkit triage mark` wrote for an
 * anchor, null when there is none.
 * @param {{env: object, stat: function, now: function}} io the variables, a stat and the clock
 * @param {string} anchor the capture file's repo root, else its `.workkit` folder's parent
 * @returns {Promise<number|null>}
 */
export async function triageMarkerAge({ env, stat, now }, anchor) {
  const marker = await stat(await triageMarkerPath(anchor, userDirOf(env)));
  return marker ? fileAge(marker.mtimeMs, await now()) : null;
}
export const suiteMarkerPath = (root, home) => markerPath('claude-suite-marker', root, home);
export const pkgMarkerPath = (root, home) => markerPath('claude-package-marker', root, home);

// The gh journals' folder name, under the markers folder.
const JOURNAL_DIR = 'claude-gh-journal';

/**
 * The folder every gh journal lives in, one file per repo root (journalPath).
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {string}
 */
export const journalDir = (home) => `${markersDir(home)}/${JOURNAL_DIR}`;

/**
 * The gh journal of a repo root, the file the gh shim appends to
 * (workflow/identity/call.js).
 * @param {string} root the repo root, or the folder outside a repo
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {Promise<string>}
 */
export const journalPath = (root, home) => markerPath(JOURNAL_DIR, root, home);

/**
 * Every gh journal on the machine with its length: the journal folder's files,
 * full paths in name order, each measured through `size`.
 * @param {function} list async, a folder's entry names, none when absent
 * @param {function} size async, a journal's length in bytes
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {Promise<{journal: string, bytes: number}[]>}
 */
export async function journalSizes(list, size, home) {
  const journals = (await list(journalDir(home))).sort().map((name) => `${journalDir(home)}/${name}`);
  return Promise.all(journals.map(async (journal) => ({ journal, bytes: await size(journal) })));
}

// The most bytes one engine read answers.
const READ_RANGE = 4 * 1024 * 1024;

/**
 * The gh journal's lines past an offset, parsed (journalLines): its bytes from
 * the offset to the end, read in ranges of READ_RANGE through `io.readRange`,
 * each decoded as a stream as it is read, so a range edge never cuts a
 * character; an absent journal, or a range that cannot be read, is no lines.
 * @param {{readRange: function}} io the engine calls register.js hands over (`ioOf`)
 * @param {string} journal the journal's path (journalSizes)
 * @param {number} bytes the offset in bytes, the lines before it skipped
 * @returns {Promise<object[]>}
 */
export async function journalTail(io, journal, bytes) {
  const decoder = new TextDecoder();
  let text = '';
  let offset = Number(bytes) || 0;
  for (;;) {
    const range = await io.readRange(journal, offset, READ_RANGE);
    if (range === null) return [];
    text += decoder.decode(range, { stream: true });
    offset += range.length;
    if (range.length < READ_RANGE) break;
  }
  return journalLines(text + decoder.decode());
}

/**
 * The journals a call changed and the offset to read each from, in `now`'s
 * order: a journal longer than its length at the call's start from that
 * length; one shorter (replaced during the call) or not there at the start
 * from 0. A journal at its starting length is left out.
 * @param {{journal: string, bytes: number}[]} marks the journals and lengths the call's record holds (journalSizes)
 * @param {{journal: string, bytes: number}[]} now the journals and their lengths after the call
 * @returns {{journal: string, bytes: number}[]}
 */
export function journalsGrown(marks, now) {
  const held = new Map(marks.map(({ journal, bytes }) => [journal, bytes]));
  return now.flatMap(({ journal, bytes }) => {
    const marked = held.get(journal) ?? 0;
    if (bytes === marked) return [];
    return [{ journal, bytes: bytes > marked ? marked : 0 }];
  });
}

// A comma-joined journal field as its list, empties dropped.
const listOf = (field) => field.split(',').filter(Boolean);

/**
 * The gh journal's lines, parsed: each line the gate prints (journalLine in
 * workflow/identity/gate.js), nine tab-separated fields, epoch ms, verb,
 * subcommand, repo, then the numbers, the labels added and the labels removed,
 * each comma-joined, then the cwd, then the session that ran gh ('' for none);
 * a line of any other shape is left out.
 * @param {string|null} text the journal's text, or a tail of it
 * @returns {Array<{ms: number, verb: string, sub: string, repo: string, numbers: string[], add: string[], remove: string[], cwd: string, session: string}>}
 */
export function journalLines(text) {
  return String(text ?? '').split('\n').flatMap((line) => {
    const fields = line.split('\t');
    if (fields.length !== 9 || !/^[0-9]+$/.test(fields[0])) return [];
    const [ms, verb, sub, repo, numbers, add, remove, cwd, session] = fields;
    return [{ ms: Number(ms), verb, sub, repo, numbers: listOf(numbers), add: listOf(add), remove: listOf(remove), cwd, session }];
  });
}

/**
 * Whether a journal line is an issue's: a `gh issue` call, or a `gh api`
 * write, whose `sub` the gate writes as `edit` or `close` when its endpoint
 * is an issue's.
 * @param {{verb: string}} line one journalLines entry
 * @returns {boolean}
 */
export const onIssue = (line) => line.verb === 'issue' || line.verb === 'api';

/**
 * A session id as a file name: every character but a letter or a digit as `_`.
 * @param {string} sessionId the session id
 * @returns {string}
 */
export function sessionKey(sessionId) {
  return String(sessionId).replace(/[^a-zA-Z0-9]/g, '_');
}

/**
 * Whether a file name is a session key (sessionKey), so a temp file a write leaves beside a marker is none.
 * @param {string} name the file name
 * @returns {boolean}
 */
export const isSessionKey = (name) => /^[a-zA-Z0-9_]+$/.test(name);

/**
 * A file's age in whole seconds; an unreadable file reads as made at the
 * epoch, so it is never fresh.
 * @param {number|null|undefined} mtimeMs the file's mtime, null when unreadable
 * @param {number} nowMs the time now
 * @returns {number}
 */
export function fileAge(mtimeMs, nowMs) {
  return Math.floor(nowMs / 1000) - Math.floor((mtimeMs ?? 0) / 1000);
}
