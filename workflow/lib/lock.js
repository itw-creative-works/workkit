/**
 * workflow/lib/lock.js: the lock folder's rules bound to the disk, CJS: the
 * create-only claim, a run lock's mark (`id.<tag>`, `gone.<tag>`, `id.orphan`),
 * its retire and its adopt, the judged retire every remover shares, the plain
 * mutex and the state mutex's path, the marker write, its locked edit and the
 * 7-day sweep of the marker folders.
 * Usage: const { takeLock, dropLock, stateLockPath } = require('./lock');
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { setTimeout: sleep } = require('timers/promises');
const { spawnSync } = require('./run');
const { readOrNull, readIfThere, namesIn } = require('./read');
const { pidAlive } = require('./proc-state');

// The days a marker outlives its last write.
const MARKER_KEEP_DAYS = 7;

// The mutex's wait: a try each LOCK_PAUSE_MS, for LOCK_TIMEOUT in all unless WORKKIT_LOCK_TIMEOUT says another.
const LOCK_TIMEOUT = 5000;
const LOCK_PAUSE_MS = 100;

// A run lock's mark: the taker's, or a removal's under way.
const MARK = /^(id|gone)\..+$/;

const DAY_MS = 86400000;

// The tags this process made, so two takes in one process never share one.
let tagCount = 0;

// The tag each plain mutex this process holds was claimed with, by its path.
const heldTags = new Map();

/** Whether <file> is a regular file. */
const isFile = (file) => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

/** Whether <dir> is a folder. */
const isDir = (dir) => {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
};

/** <file> created holding <text>, never over one there: whether this call made it. */
const created = (file, text) => {
  try {
    fs.writeFileSync(file, text, { flag: 'wx' });
    return true;
  } catch {
    return false;
  }
};

/** <file> written empty: whether it was. */
const touched = (file) => {
  try {
    fs.writeFileSync(file, '');
    return true;
  } catch {
    return false;
  }
};

/** <file> removed as `rm -f` removes it: a failure passed over. */
const removed = (file) => {
  try {
    fs.rmSync(file, { force: true });
  } catch { /* a folder, or no longer ours to remove */ }
};

/**
 * A lock folder's names; one another process is removing answers EPERM on Windows until the removal ends, and lists nothing.
 * @param {string} dir
 * @returns {string[]} none for a folder that is not there
 * @throws {Error} any other read error
 */
const lockNames = (dir) => {
  try {
    return namesIn(dir);
  } catch (err) {
    if (err.code === 'EPERM' && process.platform === 'win32') return [];
    throw err;
  }
};

/**
 * A tag no other take on this machine holds: this process's pid, a count of
 * the tags it made, and a random part against a pid used again later.
 * @returns {string}
 */
const lockTag = () => {
  tagCount += 1;
  return `${process.pid}.${tagCount}.${crypto.randomInt(32768)}`;
};

/**
 * The pid that is a tag's first field; null for a tag with none (`orphan`, `x`).
 * @param {string} tag
 * @returns {number|null}
 */
const tagPid = (tag) => {
  const [pid] = String(tag).split('.');
  return /^\d+$/.test(pid) ? Number(pid) : null;
};

/** The pid a mark's tag names (`id.<tag>`, `gone.<tag>`); null for no mark or a tag with none. */
const markPid = (mark) => (mark === null ? null : tagPid(mark.slice(mark.indexOf('.') + 1)));

/** Whether the process a mark's tag names still runs (a `gone.<tag>`'s remover, an `id.<tag>`'s taker); a tag with no pid is gone. */
const markLives = (mark) => {
  const pid = markPid(mark);
  return pid !== null && pidAlive(pid, spawnSync);
};

/**
 * Whether a process that still runs holds the lock <dir>, or is taking or removing it: a mark in it names that process.
 * @param {string} dir
 * @returns {boolean} false for a lock whose holder ended, and for none
 */
const isHeld = (dir) => lockNames(dir).some(markLives);

/**
 * Claim <dir> for <tag> (a run lock, a plain mutex): only the caller that makes
 * the folder and then creates its `claim` create-only holds it, since a `mkdir`
 * may answer 0 to two racing callers. Only into an empty folder, `id.<tag>`
 * before the claim that holds <tag> and once more after; a lost claim takes its
 * `id.<tag>` back.
 * @param {string} dir
 * @param {string} tag
 * @returns {boolean} whether this call holds it
 */
const claimDir = (dir, tag) => {
  try {
    fs.mkdirSync(dir);
  } catch {
    return false;
  }
  const claim = path.join(dir, 'claim');
  if (lockNames(dir).length > 0) return false;
  const mark = path.join(dir, `id.${tag}`);
  if (!touched(mark)) return false;
  if (!created(claim, `${tag}\n`)) {
    removed(mark);
    return false;
  }
  // A removal still running in this folder may have deleted the mark.
  touched(mark);
  return true;
};

/**
 * A run lock's mark: the `id.<tag>` its `claim` names when that file is there,
 * else its `gone.<tag>`, else `id.orphan`; null for none. Any other `id.*` is a
 * taker's leftover from a lost claim.
 * @param {string} dir
 * @returns {string|null}
 */
const lockMark = (dir) => {
  const tag = (readOrNull(path.join(dir, 'claim')) ?? '').split('\n')[0];
  if (tag !== '' && isFile(path.join(dir, `id.${tag}`))) return `id.${tag}`;
  const gone = lockNames(dir).find((name) => name.startsWith('gone.') && isFile(path.join(dir, name)));
  if (gone) return gone;
  return isFile(path.join(dir, 'id.orphan')) ? 'id.orphan' : null;
};

/**
 * The one removal of a lock, the run lock's and the plain mutex's: that exact
 * mark renamed to `gone.<own tag>`, one caller alone, then the other files,
 * `claim`, the gone file and the folder, so a removal cut off mid-way leaves
 * its gone mark or nothing.
 * @param {string} dir
 * @param {string} mark an `id.*` or `gone.*` file in <dir>
 * @returns {boolean} whether the folder went; false, the folder as it was, without
 *   <mark> or on a live remover's gone mark
 */
const retireLock = (dir, mark) => {
  if (!MARK.test(mark ?? '') || !isFile(path.join(dir, mark))) return false;
  if (mark.startsWith('gone.') && markLives(mark)) return false;
  const gone = `gone.${lockTag()}`;
  try {
    fs.renameSync(path.join(dir, mark), path.join(dir, gone));
  } catch {
    return false;
  }
  for (const name of lockNames(dir)) {
    if (name !== 'claim' && name !== gone) removed(path.join(dir, name));
  }
  removed(path.join(dir, 'claim'));
  removed(path.join(dir, gone));
  try {
    fs.rmdirSync(dir);
    return true;
  } catch {
    return false;
  }
};

/**
 * A folder with no mark, once its run is over. Empty: removed. Else `id.orphan`
 * created create-only, then a look: no mark but `id.orphan` and exactly <seen>
 * besides is retired by `id.orphan`; anything else is false, its own
 * `id.orphan` taken back. A folder made in its place differs: a new taker's
 * first file is its `id.<tag>`.
 * @param {string} dir
 * @param {string[]} [seen] its file names as read with the absent mark, before
 *   the judge (retireJudged passes them); read here, at the call, when absent
 * @returns {boolean} whether the folder went
 */
const adoptLock = (dir, seen = lockNames(dir)) => {
  try {
    fs.rmdirSync(dir);
    return true;
  } catch { /* it holds files, or it is gone */ }
  if (!isDir(dir)) return false;
  const orphan = path.join(dir, 'id.orphan');
  const made = created(orphan, '');
  const others = lockNames(dir).filter((name) => name !== 'id.orphan');
  if (lockMark(dir) !== 'id.orphan' || others.join(' ') !== [...seen].sort().join(' ')) {
    if (made) removed(orphan);
    return false;
  }
  return retireLock(dir, 'id.orphan');
};

/**
 * The steps every remover shares: the mark is read first (with none, the file
 * names), then <judge> judges; on its true the lock is over, retired by that
 * mark or adopted against those names. Any other answer of the judge means not
 * over: nothing is removed and that answer comes back. A live remover's gone
 * mark is null, the judge never asked.
 * @param {string} dir
 * @param {function(string): *} judge true for a lock that is over; it may answer a promise
 * @returns {Promise<*>} true removed, false over but not removed (another caller
 *   was first), null a live remover's, or the judge's own other answer
 */
const retireJudged = async (dir, judge) => {
  const mark = lockMark(dir);
  if (mark?.startsWith('gone.') && markLives(mark)) return null;
  const seen = mark ? [] : lockNames(dir);
  const verdict = await judge(dir);
  if (verdict !== true) return verdict;
  return mark ? retireLock(dir, mark) : adoptLock(dir, seen);
};

/**
 * The state mutex's path in the machine folder <userDir>: the lock every
 * writer of the machine's own files takes.
 * @param {string} userDir
 * @returns {string}
 */
const stateLockPath = (userDir) => `${userDir}/.state.lock`;

/** <dir> claimed with a new tag of this process's, the tag kept for dropLock: whether it is held. */
const claimTagged = (dir) => {
  const tag = lockTag();
  if (!claimDir(dir, tag)) return false;
  heldTags.set(dir, tag);
  return true;
};

/**
 * The plain mutex's judge: over when its mark names a process that has ended;
 * a mark naming none (no mark, `id.orphan`) only when the folder's names are <first>
 * and no `id.<tag>` in it names a process that still runs (a taker before its claim).
 * @param {string} dir
 * @param {string|null} first the names the taker saw that folder hold on its first
 *   failed try, given only on its last try; null for none
 * @returns {boolean}
 */
const holderGone = (dir, first) => {
  const pid = markPid(lockMark(dir));
  if (pid !== null) return !pidAlive(pid, spawnSync);
  const names = lockNames(dir);
  if (names.some((name) => name.startsWith('id.') && markLives(name))) return false;
  return first !== null && names.join(' ') === first;
};

/**
 * The wait for a mutex, by msOf of bounded.js (loaded here alone: it requires platform.js, which requires this file).
 * @param {object} env the variables
 * @returns {number} WORKKIT_LOCK_TIMEOUT's ms, else LOCK_TIMEOUT
 * @throws {Error} msOf's line for a value outside the rule
 */
const lockTimeout = (env) => require('./bounded').msOf(env, 'WORKKIT_LOCK_TIMEOUT', LOCK_TIMEOUT);

/**
 * Take the mutex <dir>: its parent made, then a tagged claimDir tried every 100ms for
 * WORKKIT_LOCK_TIMEOUT ms, or until <deadline> where it comes first, or not taken at once
 * when this process cannot write the parent. A failed try retires a lock whose
 * holder ended (retireJudged, holderGone) and claims it on the same try; a
 * folder naming no holder only on the last try, and only when its names are the
 * ones the first failed try saw. Only a caller that took it drops it.
 * @param {string} dir
 * @param {{deadline?: number}} [options] `deadline`: the time (`Date.now()`'s) past which no try waits, none by default
 * @returns {Promise<boolean>} whether it is held: false after the wait, or at once for a parent it cannot write
 * @throws {Error} msOf's line for a WORKKIT_LOCK_TIMEOUT outside its rule, before anything is made
 */
const takeLock = async (dir, { deadline = Infinity } = {}) => {
  // Never under two: holderGone compares the first try's look with the last's.
  const most = Math.max(2, Math.ceil(lockTimeout(process.env) / LOCK_PAUSE_MS));
  const parent = path.dirname(dir);
  try {
    fs.mkdirSync(parent, { recursive: true });
    fs.accessSync(parent, fs.constants.W_OK);
  } catch {
    return false;
  }
  let first = null;
  for (let tries = 1; ; tries += 1) {
    if (claimTagged(dir)) return true;
    if (tries === 1 && markPid(lockMark(dir)) === null) first = lockNames(dir).join(' ');
    const waited = tries >= most;
    if (await retireJudged(dir, (at) => holderGone(at, waited ? first : null)) === true && claimTagged(dir)) return true;
    const left = deadline - Date.now();
    if (waited || left <= 0) return false;
    await sleep(Math.min(LOCK_PAUSE_MS, left));
  }
};

/**
 * Drop the mutex <dir> this process took: retired by its own mark (retireLock),
 * so a lock another taker holds is never removed.
 * @param {string} dir
 */
const dropLock = (dir) => {
  const tag = heldTags.get(dir);
  if (tag === undefined) return;
  heldTags.delete(dir);
  retireLock(dir, `id.${tag}`);
};

/** A folder's entries of one kind (`isFile`, `isDirectory`) as paths; none for a folder that cannot be read. */
const pathsIn = (dir, kind) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry[kind]()).map((entry) => path.join(dir, entry.name));
  } catch {
    return [];
  }
};

/**
 * Remove each regular file in <dir> last written over <days> ago; a folder
 * there is never entered, and a file that will not go is passed over.
 * @param {string} dir
 * @param {number} days
 * @returns {string[]} the files removed
 */
const removeOld = (dir, days) => {
  const oldest = Date.now() - days * DAY_MS;
  return pathsIn(dir, 'isFile').filter((file) => {
    try {
      if (fs.statSync(file).mtimeMs >= oldest) return false;
      fs.rmSync(file, { force: true });
      return true;
    } catch {
      // Gone already, or another writer's.
      return false;
    }
  });
};

/**
 * Each marker kind's folder under the markers folder (`markersDir` of
 * hooks/mods/markers.js, loaded here alone: a run with no root needs no module of the hooks).
 * @param {string} home the machine folder
 * @returns {string[]}
 */
const markerFolders = (home) => pathsIn(require('../../hooks/mods/markers.js').markersDir(home), 'isDirectory');

/**
 * Remove each marker last written over MARKER_KEEP_DAYS ago (removeOld); a
 * folder there (a lock) is never entered. It never fails a writer.
 * @param {string} home the machine folder
 * @returns {string[]} the markers removed
 */
const sweepMarkers = (home) => markerFolders(home).flatMap((dir) => removeOld(dir, MARKER_KEEP_DAYS));

/**
 * Write the marker <file> holding <text> whole (writeWhole of write.js, loaded here alone: it requires
 * platform.js, which requires this file), its folder made first and the mode of a marker already there
 * kept, then sweep the old markers. So no reader sees half a marker.
 * @param {string} file the marker's path (markerPath of hooks/mods/markers.js)
 * @param {string} home the machine folder
 * @param {string} [text] the marker's content, empty by default
 */
const writeMarker = (file, home, text = '') => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const held = fs.statSync(file, { throwIfNoEntry: false });
  require('./write').writeWhole(file, text, held && { mode: held.mode & 0o777 });
  sweepMarkers(home);
};

/**
 * Change the marker <file>'s text under `<file>.lock`: its text read, <edit> applied, a
 * changed text written through writeMarker (the sweep runs), an edit answering null removing the file.
 * With no file nothing is taken, made or written, unless `create` hands the edit null under the
 * lock; a file there it cannot read then rejects, never written over. A lock not taken in time
 * (takeLock's wait, or by `deadline`) edits anyway; one taken is dropped on every way out.
 * @param {string} file the marker's path (sessionMarkerPath of hooks/mods/markers.js)
 * @param {string} home the machine folder
 * @param {(text: string|null) => string|null} edit the text edit, null for no file
 * @param {{create?: boolean, deadline?: number}} [options] `create`: a missing file is made from the edit of null; `deadline`: takeLock's
 * @returns {Promise<boolean>} whether it wrote or removed, false for an unreadable file without `create`; a failed write or removal rejects
 */
const editMarker = async (file, home, edit, { create = false, deadline } = {}) => {
  if (!create && !isFile(file)) return false;
  const lock = `${file}.lock`;
  const locked = await takeLock(lock, { deadline });
  try {
    const held = create ? readIfThere(file) : readOrNull(file);
    if (held === null && !create) return false;
    const text = edit(held);
    if (text === held) return false;
    if (text === null) {
      fs.rmSync(file);
      sweepMarkers(home);
      return true;
    }
    writeMarker(file, home, text);
    return true;
  } finally {
    if (locked) dropLock(lock);
  }
};

module.exports = {
  claimDir, lockMark, retireLock, adoptLock, retireJudged, lockTimeout, takeLock, dropLock, stateLockPath, removeOld, markerFolders, sweepMarkers,
  writeMarker, editMarker, lockNames, lockTag, markPid, isHeld, isFile, isDir, DAY_MS, MARKER_KEEP_DAYS,
};
