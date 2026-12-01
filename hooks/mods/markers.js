/**
 * hooks/mods/markers.js: the files the hooks name by content: the review, full-panel,
 * triage, checkpoint, suite and package markers, the one builder of the session-keyed ones, the owner passes (findings and ship), their session read and their one writer, the gh shim's journals, a call's mark of them
 * and the read of what it changed, a file's age, and
 * the folder Git Bash means by a path the shell spelled, which the module's
 * variables and the guard facts go through, the home variables that rule
 * cannot read, and the session's PATH with the
 * git shim's folder first. Writers and readers name each
 * file through the one derivation, so the two sides never drift apart.
 */

import { userDirOf } from './log.js';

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
const HOME_VARS = ['WORKFLOW_HOME', 'WORKFLOW_CLAUDE_HOME', 'HOME'];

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
 * @param {string} dir the marker folder's name (`claude-checkpoint-marker`)
 * @param {string} sessionId the session id (CLAUDE_CODE_SESSION_ID)
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {string}
 */
export const sessionMarkerPath = (dir, sessionId, home) => `${markersDir(home)}/${dir}/${sessionKey(sessionId)}`;

// Each marker the hooks and the marker scripts share, by its folder's name.
export const reviewMarkerPath = (root, home) => markerPath('claude-review-marker', root, home);
export const reviewFullMarkerPath = (root, home) => markerPath('claude-review-full-marker', root, home);
export const triageMarkerPath = (anchor, home) => markerPath('claude-triage-marker', anchor, home);
/** The triage marker's age in seconds up to which a triage run is going. */
export const TRIAGE_MAX_AGE_S = 1800;

/**
 * The checkpoint marker `workkit checkpoint safe` writes for a session
 * (sessionMarkerPath).
 * @param {string} sessionId the session id (CLAUDE_CODE_SESSION_ID)
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {string}
 */
export const checkpointMarkerPath = (sessionId, home) => sessionMarkerPath('claude-checkpoint-marker', sessionId, home);

/**
 * The marker holding the repo root of a session's project root, one line:
 * where `workkit batch` finds the session's plan (sessionMarkerPath).
 * @param {string} sessionId the session id (CLAUDE_CODE_SESSION_ID)
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {string}
 */
export const batchHomePath = (sessionId, home) => sessionMarkerPath('claude-batch-home', sessionId, home);

/**
 * The refresh marker of a batch plan's repo root (markerPath): the time in
 * milliseconds the workflow:batch hook last started the feed program's `start` for it.
 * @param {string} root the plan's repo root
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {Promise<string>}
 */
export const batchFreshPath = (root, home) => markerPath('claude-batch-fresh', root, home);

/**
 * The file safety:owner-pass holds a session's pass in (PASSES in
 * owner-pass.js), `markers/claude-<pass>-pass/<session>` (sessionMarkerPath).
 * @param {string} pass the pass (`findings`, `ship`)
 * @param {string} sessionId the session id (CLAUDE_CODE_SESSION_ID)
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {string}
 */
export const passPath = (pass, sessionId, home) => sessionMarkerPath(`claude-${pass}-pass`, sessionId, home);

/**
 * The pass file of the session in CLAUDE_CODE_SESSION_ID, under the machine
 * folder the variables name; null with no session id.
 * @param {string} pass the pass (`findings`, `ship`)
 * @param {object} env the variables as a guard reads them (guardEnv in facts.js)
 * @returns {string|null}
 */
export function sessionPassPath(pass, env) {
  const session = env.CLAUDE_CODE_SESSION_ID;
  return session ? passPath(pass, session, userDirOf(env)) : null;
}

/**
 * The text of the pass the call's session holds (sessionPassPath); null with
 * no session id, which reads nothing, and where there is no file.
 * @param {string} pass the pass (`findings`, `ship`)
 * @param {{env: object, read: function}} facts the call's facts (facts.js bashFacts)
 * @returns {Promise<string|null>}
 */
export async function heldPass(pass, facts) {
  const path = sessionPassPath(pass, facts.env);
  return path ? facts.read(path) : null;
}

/**
 * The one writer a guard and the cut change a session's pass through: the
 * facts' locked edit (editMarker in workflow/lib/lock.js) of the session's
 * pass file. No session id, no pass file or an unchanged text writes nothing.
 * @param {string} pass the pass (`findings`, `ship`)
 * @param {{env: object, editMarker: function}} facts the call's facts (facts.js bashFacts)
 * @param {(held: string) => string} edit the text edit (owner-pass.js)
 * @returns {Promise<{wrote: boolean, failed: string|null}>} whether the locked edit changed
 *   the pass, and null or the reason the write failed, the pass's path in it
 */
export async function editPass(pass, facts, edit) {
  const path = sessionPassPath(pass, facts.env);
  if (!path) return { wrote: false, failed: null };
  try {
    return { wrote: await facts.editMarker(path, edit), failed: null };
  } catch (err) {
    return { wrote: false, failed: `the ${pass} pass at ${path} could not be written (${err?.message ?? err})` };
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

/**
 * The gh journal a folder's calls write, as the shim keys it: the journal of
 * the folder's git root, else of the folder itself.
 * @param {function} gitTop async, a folder's git root or null
 * @param {string} cwd the folder
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {Promise<string>}
 */
export async function journalFor(gitTop, cwd, home) {
  return journalPath((await gitTop(cwd)) || cwd, home);
}

// The most bytes one engine read answers.
const READ_RANGE = 4 * 1024 * 1024;

/**
 * The gh journal's lines past an offset, parsed (journalLines): its bytes from
 * the offset to the end, read in ranges of READ_RANGE through `io.readRange`,
 * each decoded as a stream as it is read, so a range edge never cuts a
 * character; an absent journal, or a range that cannot be read, is no lines.
 * @param {{readRange: function}} io the engine calls register.js hands over (`ioOf`)
 * @param {string} journal the journal's path (journalFor, journalSizes)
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
 * The mark a Bash call's tool.call leaves for its PostToolUse, keyed by the
 * call: per gh journal on the machine (journalSizes), its path line, then a
 * line of its length in bytes before the call ran (journalMarkText).
 * @param {string} toolUseId the call's tool_use_id
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {Promise<string>}
 */
export const journalMarkPath = (toolUseId, home) => markerPath('claude-gh-journal-mark', toolUseId, home);

/**
 * A mark's text: a path line and a length line per journal, in the order given.
 * A live mark is never empty: with no journal it is one empty line, as '' is an ended one.
 * @param {{journal: string, bytes: number}[]} sized the journals and their lengths (journalSizes)
 * @returns {string}
 */
export function journalMarkText(sized) {
  return sized.length === 0 ? '\n' : sized.map(({ journal, bytes }) => `${journal}\n${bytes}`).join('\n');
}

/**
 * A mark's journals and lengths, in the mark's order (journalMarkText); the
 * one empty line of a mark with no journal is none.
 * @param {string} text the mark's text
 * @returns {{journal: string, bytes: number}[]}
 */
export function journalMarks(text) {
  const parts = text.split('\n');
  const marks = [];
  for (let i = 0; i < parts.length; i += 2) {
    if (parts[i]) marks.push({ journal: parts[i], bytes: Number(parts[i + 1]) });
  }
  return marks;
}

/**
 * The start a Bash call's tool.call leaves beside its journal mark, keyed by
 * the call (callStartText): its start time and its folder's repo root.
 * @param {string} toolUseId the call's tool_use_id
 * @param {string} home the machine folder (userDirOf in hooks/mods/log.js)
 * @returns {Promise<string>}
 */
export const callStartPath = (toolUseId, home) => markerPath('claude-call-start', toolUseId, home);

/**
 * A call start's text: a line of the start time in epoch ms, then a line of
 * the repo root ('' outside one). A live start is never empty: its time line is always there.
 * @param {{ms: number, root: string|null}} start
 * @returns {string}
 */
export const callStartText = ({ ms, root }) => `${ms}\n${root ?? ''}`;

/**
 * A call start read back (callStartText): `ms` null when the first line is no
 * time, `root` null when the call began outside a repo.
 * @param {string} text the start's text
 * @returns {{ms: number|null, root: string|null}}
 */
export function callStartOf(text) {
  const [ms = '', root = ''] = text.split('\n');
  return { ms: /^[0-9]+$/.test(ms) ? Number(ms) : null, root: root || null };
}

/**
 * The journals a call changed and the offset to read each from, in `now`'s
 * order: a journal longer than its mark from its marked length; one shorter
 * (replaced during the call) or not in the mark from 0. A journal at its
 * marked length is left out.
 * @param {{journal: string, bytes: number}[]} marks the mark's journals (journalMarks)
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
 * A file's age in whole seconds; an unreadable file reads as made at the
 * epoch, so it is never fresh.
 * @param {number|null|undefined} mtimeMs the file's mtime, null when unreadable
 * @param {number} nowMs the time now
 * @returns {number}
 */
export function fileAge(mtimeMs, nowMs) {
  return Math.floor(nowMs / 1000) - Math.floor((mtimeMs ?? 0) / 1000);
}
