#!/usr/bin/env node
/* eslint-disable no-console */
// workflow/lib/snapshot.js: the repo snapshot `workkit proof red` runs against,
// which workflow:snapshot takes at the claim to status:building: take, add
// issues, the stale check and the judged drop, as exports and as the command the
// hook runs; a reader's use of it; and the daily sweep of every one on the machine.
// Its folder is snapshotPath's (hooks/mods/snapshot.js), keyed by the root as given.
// Usage: node snapshot.js take <root> [--repo=<owner/name>] [issue]... | add <root> <issue>... | stale <root> [repo] | drop <root>

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { setTimeout: sleep } = require('timers/promises');
const { spawn } = require('./run');
const { ioIn } = require('./io');
const { headSha, gitIn } = require('./git');
const { signalCode, exitOf, END_SIGNALS } = require('./detach');
const { unreadPathStop } = require('./platform');
const { sayAs } = require('./say');
const { readOrNull, namesIn, entriesIn } = require('./read');
const { removeCopy } = require('./remove-copy');
const { removeLater, removeMarked } = require('./remove-later');
const { lockTimeout, takeLock, dropLock, isDir } = require('./lock');
const { markUse, inUse } = require('./in-use');
const {
  issuesFile, claimedAt, recordedIn, placeIn, openAmong, snapshotVerdict,
} = require('./snapshot-judge');
const { settingsAt } = require('./settings');
const { snapshotDays } = require('../../hooks/mods/settings.js');
const { snapshotHome, snapshotPath } = require('../../hooks/mods/snapshot.js');
const { sha1Hex, shellEnvOf } = require('../../hooks/mods/markers.js');
const { rosterOf } = require('../../hooks/mods/optin.js');
const { BUILDING, buildingList } = require('../../hooks/mods/gh.js');
const { issuesAt } = require('../../hooks/mods/proof.js');
const { WORKING_READS, UNBORN_READS } = require('../../hooks/mods/proof-guard.js');
const { rowsOf } = require('../../hooks/mods/text.js');

const USAGE_CODE = 64;

const REPO_FLAG = '--repo=';

// A snapshot's name in the snapshot home, and its copy's: one a claim is making, or one moved aside to be removed.
// The rest beside a snapshot (`.lock`, `.take`, `.waiting`) never ends in six characters, or a sweep would clear it as a copy.
const SNAPSHOT = /^[0-9a-f]{40}$/;
const COPY = /^([0-9a-f]{40})\.[A-Za-z0-9]{6}$/;

// How old a copy nobody uses has to be to go, past the hook's 600s timeout. Its age alone proves nothing (clearCopy asks both).
const STALE_COPY_MS = 10 * 60 * 1000;

const COPY_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

// How long a take waits for a proof still reading the snapshot it replaces, and its pause between two looks, for that and for its turn.
const USE_WAIT_MS = 2 * 60 * 1000;
const USE_POLL_MS = 100;

// The copy as a child Node process, so a take awaits it and a signal reaches the take meanwhile.
const TREE_COPY = path.join(__dirname, 'tree-copy.js');
const COPY_SCRIPT = 'try { require(process.argv[1]).copyTree(process.argv[2], process.argv[2], process.argv[3]); } catch (err) { process.stderr.write(`${err.message}\\n`); process.exitCode = 1; }';

// Off Windows the copy leads its own process group, so a signal ends it and every git under it.
const OWN_GROUP = process.platform !== 'win32';

// The command's own lines open with `snapshot:`; a step's error is its words
// alone, which the hook puts after its own notice.
const say = sayAs('snapshot');

/** A step's error on stderr, as its words alone, and the step's failed code. */
const failed = (text) => {
  console.error(text);
  return 1;
};

/** git in `root`: its status and its stdout as bytes. */
const git = (root, args) => gitIn(root, args, { stdio: ['ignore', 'pipe', 'ignore'] });

const shellEnv = () => shellEnvOf(process.env, process.platform);

/** The snapshot folder of a root, under the kit's cache folder. */
const snapshotDir = (root) => snapshotPath(root, shellEnv());

/**
 * `step()` under the snapshot's lock, `<dir>.lock`, which every mark of a use
 * and every check before a rename takes, so a removal never crosses a use.
 * @param {string} dir the snapshot's folder
 * @param {function(boolean): *} step sync, handed whether the lock was taken in time
 * @returns {Promise<*>} its answer
 */
const locked = async (dir, step) => {
  const lock = `${dir}.lock`;
  const held = await takeLock(lock);
  try {
    return step(held);
  } finally {
    if (held) dropLock(lock);
  }
};

/**
 * The working diff's root-relative paths, NUL-separated: modified, staged and
 * deleted against HEAD (a rename as both halves), then the untracked files; in
 * a repo with no commit the staged list stands in for the diff against HEAD.
 * The reads are the qa check's (WORKING_READS in hooks/mods/proof-guard.js).
 * @param {string} root
 * @returns {Buffer|null} the list, null when a read failed
 */
const workingPaths = (root) => {
  const born = headSha(root) !== null;
  const lists = [];
  for (const args of born ? WORKING_READS : UNBORN_READS) {
    const res = git(root, args);
    if (res.status !== 0) return null;
    lists.push(res.stdout);
  }
  return Buffer.concat(lists);
};

/** Issue numbers as a list file holds them, one a line. */
const listText = (numbers) => numbers.map((n) => `${n}\n`).join('');

/** The list of the numbers no snapshot holds yet: each take adds its own before it waits, so one cut off loses none. */
const waitingFile = (dir) => `${dir}.waiting`;

/** Every waiting number, the oldest first, then the claim's own, which a snapshot that went since may have taken off the file. */
const allClaimed = (dir, issues) => [...rowsOf(readOrNull(waitingFile(dir)) ?? ''), ...issues];

/**
 * The numbers added to the snapshot's issues list, each once, its time set, so a removal judged before now sees the claim.
 * @throws {Error} its line
 */
const record = (dir, issues) => {
  const held = recordedIn(dir);
  const added = [...new Set(issues)].filter((n) => !held.includes(n));
  const now = new Date();
  try {
    fs.appendFileSync(issuesFile(dir), listText(added));
    fs.utimesSync(issuesFile(dir), now, now);
  } catch {
    throw new Error(`could not record the issues in ${dir}`);
  }
};

/**
 * Every claimed number (allClaimed) recorded on the snapshot that stands, its tree left as it is; then no number waits.
 * @throws {Error} its line
 */
const recordAll = (dir, issues, held) => {
  record(dir, allClaimed(dir, issues));
  // With no lock another take may be adding its number, so the file stays for the next one.
  if (held) fs.rmSync(waitingFile(dir), { force: true });
};

/** A folder's own number on its disk, null with none there: another snapshot moved into the same place has another. */
const folderId = (dir) => fs.statSync(dir, { bigint: true, throwIfNoEntry: false })?.ino ?? null;

/** Whether a folder of its own is at `at`, never a link to one: what a link names is not the kit's to clear. */
const realDir = (at) => fs.lstatSync(at, { throwIfNoEntry: false })?.isDirectory() === true;

/**
 * The snapshot renamed to a copy's name, `<dir>.<six characters>`, and marked used by
 * this process, so no sweep meets its removal; under the lock, once nobody uses it. A link
 * is renamed alone: a mark would land in the folder it points at.
 */
const setAside = (dir) => {
  const aside = `${dir}.${Array.from(crypto.randomBytes(6), (b) => COPY_CHARS[b % COPY_CHARS.length]).join('')}`;
  const unmark = realDir(dir) ? markUse(dir) : () => {};
  try {
    fs.renameSync(dir, aside);
  } catch (err) {
    unmark();
    throw err;
  }
  return aside;
};

/**
 * The copy at <copy> removed once nobody uses it and it is older than STALE_COPY_MS; a link is left as it is.
 * @param {string} copy
 * @returns {Promise<boolean>} whether it went
 * @throws {Error} the removal's
 */
const clearCopy = async (copy) => {
  const left = await locked(copy.slice(0, copy.lastIndexOf('.')), (held) => {
    if (!held || !realDir(copy) || inUse(copy) || Date.now() - fs.lstatSync(copy).mtimeMs <= STALE_COPY_MS) return false;
    markUse(copy);
    return true;
  });
  if (left) removeMarked(copy);
  return left;
};

/** Each copy beside the snapshot at `dir` cleared (clearCopy); one that will not go waits for a later sweep. */
const clearCopies = async (dir) => {
  for (const name of namesIn(path.dirname(dir))) {
    if (COPY.exec(name)?.[1] !== path.basename(dir)) continue;
    try {
      await clearCopy(path.join(path.dirname(dir), name));
    } catch { /* a later claim or the daily sweep */ }
  }
};

/** The tree copied into the copy `part` by a child process (COPY_SCRIPT), which is marked as using it, its words on stderr; its code. */
const copyApart = (root, part, stop) => new Promise((resolve) => {
  const child = spawn(process.execPath, ['-e', COPY_SCRIPT, TREE_COPY, root, path.join(part, 'tree')], {
    stdio: ['ignore', 'inherit', 'inherit'], detached: OWN_GROUP, windowsHide: true,
  });
  stop.child = child;
  const unmark = child.pid === undefined ? () => {} : markUse(part, child.pid);
  child.on('error', (err) => resolve(failed(err.message)));
  child.on('close', (code, signal) => {
    stop.child = null;
    unmark();
    resolve(exitOf(code, signal));
  });
});

/** A signal's end of the copy running for `stop`: its whole group off Windows, the child alone on it. */
const endCopy = (stop, signal) => {
  const { child } = stop;
  if (child === null || child.pid === undefined) return;
  try {
    if (OWN_GROUP) process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch {
    // Gone already: its close is on its way.
  }
};

/**
 * The copy `part` filled: head, paths, repo, then the tree; 1 with the error
 * said. A signal (`stop.code`) ends it at the tree or right after.
 */
const fill = async (root, part, repo, stop) => {
  const sha = headSha(root);
  if (!sha) return failed(`${root} has no HEAD commit`);
  try {
    fs.writeFileSync(path.join(part, 'head'), `${sha}\n`);
    fs.writeFileSync(path.join(part, 'repo'), `${root}\n${repo}\n`);
  } catch {
    return failed(`could not write into ${part}`);
  }
  try {
    const paths = workingPaths(root);
    if (paths === null) throw new Error('unread');
    fs.writeFileSync(path.join(part, 'paths'), paths);
  } catch {
    return failed(`could not list the working diff of ${root}`);
  }
  try {
    fs.mkdirSync(path.join(part, 'tree'));
  } catch (err) {
    return failed(err.message);
  }
  if (stop.code !== null) return stop.code;
  const copied = await copyApart(root, part, stop);
  return stop.code ?? (copied === 0 ? 0 : 1);
};

/**
 * One try, under the lock, to put the filled copy in place: its issues every
 * claimed one (allClaimed), then each of the old snapshot's still open; its own
 * mark of use ended last, then no number waits. An old one claimed since `judged` stays and takes the numbers instead (recordAll).
 * @returns {{done: boolean, aside?: string}} `done` false while the old one is in use; `aside` the old one, renamed
 * @throws {Error} its line
 */
const swap = (dir, part, issues, { unmark, judged, open }) => {
  const there = folderId(dir);
  // The chat of that claim may have edited since, so the copy can hold its work.
  if (there !== null && claimedAt(dir) !== judged) {
    recordAll(dir, issues, true);
    return { done: true };
  }
  if (there !== null && inUse(dir)) return { done: false };
  record(part, [...allClaimed(dir, issues), ...recordedIn(dir).filter((n) => open.some(({ number }) => number === n))]);
  let aside;
  try {
    if (there !== null) aside = setAside(dir);
  } catch {
    throw new Error(`could not replace the snapshot at ${dir}`);
  }
  try {
    unmark();
    fs.renameSync(part, dir);
  } catch {
    if (aside !== undefined) fs.renameSync(aside, dir);
    throw new Error(`could not move ${part} into place at ${dir}`);
  }
  fs.rmSync(waitingFile(dir), { force: true });
  return { done: true, aside };
};

/**
 * The filled copy `part` put in place of the `old` snapshot (swap), waiting up to USE_WAIT_MS for a proof
 * that still reads that one, which is kept past that, else removed once the new one stands. 1 with the
 * error said; a signal ends the wait.
 */
const place = async (dir, part, issues, { old, unmark, stop }) => {
  const until = Date.now() + USE_WAIT_MS;
  for (;;) {
    if (stop.code !== null) return stop.code;
    let put;
    try {
      put = await locked(dir, (held) => (held ? swap(dir, part, issues, { unmark, ...old }) : { done: false }));
    } catch (err) {
      return failed(err.message);
    }
    if (put.done) {
      if (put.aside !== undefined) removeLater(put.aside);
      return 0;
    }
    if (Date.now() >= until) return failed(`could not replace the snapshot at ${dir}`);
    await sleep(USE_POLL_MS);
  }
};

/**
 * The take joining the snapshot that stands (recordAll), nothing copied.
 * @returns {Promise<number|null>} 0, 1 with the error said, null for a snapshot that went at that moment
 */
const join = async (dir, issues) => {
  try {
    return await locked(dir, (held) => {
      if (folderId(dir) === null) return null;
      recordAll(dir, issues, held);
      return 0;
    });
  } catch (err) {
    return failed(err.message);
  }
};

/** A fresh copy of `root` built beside the `old` snapshot, then put in its place (place); one that fails or is ended is removed. */
const copyAfresh = async (root, dir, issues, { repo, old, stop }) => {
  let part;
  let unmark;
  try {
    await clearCopies(dir);
    part = fs.mkdtempSync(`${dir}.`);
    unmark = markUse(part);
  } catch {
    return failed(`could not make a folder beside ${dir}`);
  }
  try {
    const rc = await fill(root, part, repo, stop);
    return rc === 0 ? await place(dir, part, issues, { old, unmark, stop }) : rc;
  } finally {
    removeCopy(part);
  }
};

/**
 * The take whose turn it is. It joins a snapshot made since `seen` was read, by the take it waited for,
 * or one an issue at status:building still holds; else it copies, what it replaces read before the copy.
 */
const joinOrCopy = async (root, dir, issues, { repo, seen, stop }) => {
  const there = folderId(dir);
  const isNew = there !== null && there !== seen;
  // The time first: a claim between the two reads then shows as one.
  const judged = claimedAt(dir);
  const open = isNew ? [] : await openAmong(recordedIn(dir), root, placeIn(dir).repo);
  if (stop.code !== null) return stop.code;
  if (isNew || open.some(({ stage }) => stage === BUILDING)) {
    const joined = await join(dir, issues);
    if (joined !== null) return joined;
  }
  return copyAfresh(root, dir, issues, { repo, old: { judged, open }, stop });
};

/**
 * The claim's snapshot of `root`, one take of a repo at a time: its numbers on the disk, the
 * wait for its turn (`<dir>.take`), then a join or a fresh copy (joinOrCopy). A failed take removes its
 * copy, keeps any snapshot and leaves its numbers waiting; so does one a HUP, INT or TERM ends, in its
 * wait or its copy, which answers 129, 130 or 143. Its signal handlers are gone once it answers.
 * @param {string} root the repo root, the snapshot's key as given
 * @param {string[]} [issues] the claimed numbers, recorded each once
 * @param {string} [repo] the repo they are in, owner/name; the folder's own when empty
 * @returns {Promise<number>} 0, 1 with the error on stderr, or a signal's code
 */
const take = async (root, issues = [], repo = '') => {
  const dir = await snapshotDir(root);
  const seen = folderId(dir);
  const stop = { code: null, child: null };
  const handlers = END_SIGNALS.map((signal) => [signal, () => {
    stop.code ??= signalCode(signal);
    endCopy(stop, signal);
  }]);
  for (const [signal, handler] of handlers) process.on(signal, handler);
  const turn = `${dir}.take`;
  let isMine = false;
  try {
    try {
      await locked(dir, () => fs.appendFileSync(waitingFile(dir), listText(issues)));
    } catch {
      return failed(`could not write beside ${dir}`);
    }
    while (!isMine) {
      isMine = await takeLock(turn);
      if (stop.code !== null) return stop.code;
      // takeLock waits by itself, but answers at once for a folder it cannot write.
      if (!isMine) await sleep(USE_POLL_MS);
    }
    return await joinOrCopy(root, dir, issues, { repo, seen, stop });
  } finally {
    if (isMine) dropLock(turn);
    for (const [signal, handler] of handlers) process.removeListener(signal, handler);
  }
};

/**
 * The numbers recorded on the snapshot's issues list, each once. A lock not
 * taken in time records them anyway.
 * @param {string} root
 * @param {string[]} issues
 * @returns {Promise<number>} 0, or 1 when the list cannot be written
 */
const add = async (root, issues) => {
  const dir = await snapshotDir(root);
  try {
    await locked(dir, () => record(dir, issues));
    return 0;
  } catch (err) {
    return failed(err.message);
  }
};

/**
 * Whether the snapshot is stale: 0 when none of its issues is still at
 * status:building, 1 while one is or none is recorded (a claim whose numbers
 * could not be read), 2 when GitHub cannot answer. The read runs in `root`.
 * @param {string} root
 * @param {string} [repo] the repo the read names, the folder's own when empty
 * @returns {Promise<number>}
 */
const stale = async (root, repo = '') => {
  const recorded = recordedIn(await snapshotDir(root));
  if (recorded.length === 0) return 1;
  const building = issuesAt((await buildingList(ioIn(process.env).run, { repo, cwd: root })).text, BUILDING);
  if (building === null) return 2;
  return building.some((n) => recorded.includes(String(n))) ? 1 : 0;
};

/**
 * The snapshot of `root` marked used by this process while it reads it. A lock
 * not taken in time marks it anyway.
 * @param {string} root
 * @returns {Promise<(function(): void)|null>} ends the use; null with no snapshot there
 */
const useSnapshot = async (root) => {
  const dir = await snapshotDir(root);
  if (!isDir(path.join(dir, 'tree'))) return null;
  return locked(dir, () => (isDir(path.join(dir, 'tree')) ? markUse(dir) : null));
};

/**
 * The snapshot at `dir` removed once nobody uses it and the judge lets it go
 * (snapshotVerdict), renamed first, so a removal cut off leaves none in place. A claim
 * recorded while GitHub was asked keeps it: the answer was about the work before it.
 * @param {string} dir
 * @param {string|null} root its repo's root, null when not known
 * @param {number|null} [days] the judge's age limit, null for none
 * @returns {Promise<{stays: boolean, why: string}>} the judge's answer, or that it is in use
 * @throws {Error} a rename or a removal that failed
 */
const clearSnapshot = async (dir, root, days = null) => {
  const busy = { stays: true, why: 'in use' };
  const judged = claimedAt(dir);
  const verdict = inUse(dir) ? busy : await snapshotVerdict(dir, root, days);
  if (verdict.stays) return verdict;
  const aside = await locked(dir, (held) => (held && !inUse(dir) && claimedAt(dir) === judged ? setAside(dir) : null));
  if (aside === null) return busy;
  removeMarked(aside);
  return verdict;
};

/**
 * The snapshot removed once it is judged a leftover (clearSnapshot).
 * @param {string} root
 * @returns {Promise<number>} 0 whether or not it went, a failed removal said
 */
const drop = async (root) => {
  const dir = await snapshotDir(root);
  try {
    if (realDir(dir)) await clearSnapshot(dir, root);
  } catch (err) {
    console.error(`could not remove the snapshot at ${dir}: ${err.message}`);
  }
  return 0;
};

/**
 * Every snapshot on the machine judged (clearSnapshot), its repo's snapshot.keepDays the age limit (snapshotDays), and every
 * copy swept (clearCopy), a link passed over. One with no `repo` file gets its root from the roster entry whose SHA-1 is its name.
 * A bad snapshot.keepDays keeps its snapshot, the fault its line.
 * @param {function(string): void} tell a line for each one removed, and each snapshot kept, with the reason
 */
const sweepSnapshots = async (tell) => {
  const home = snapshotHome(shellEnv());
  const roster = await rosterOf(shellEnv(), async (file) => readOrNull(file));
  const roots = new Map(await Promise.all(Object.keys(roster?.repos ?? {}).map(async (root) => [await sha1Hex(root), root])));
  for (const { name } of entriesIn(home).filter((entry) => entry.isDirectory())) {
    const at = `${home}/${name}`;
    try {
      if (COPY.test(name) && await clearCopy(at)) tell(`removed ${at} (a copy no claim finished)`);
      if (!SNAPSHOT.test(name)) continue;
      const root = placeIn(at).root ?? roots.get(name) ?? null;
      const { stays, why } = await clearSnapshot(at, root, snapshotDays(settingsAt(root)));
      tell(`${stays ? 'kept' : 'removed'} ${at} (${why})`);
    } catch (err) {
      tell(`could not remove ${at}: ${err.message}`);
    }
  }
};

/** take's call: the repo's flag first, when given, then the issues. */
const takeArgs = (root, args) => (args[0]?.startsWith(REPO_FLAG)
  ? take(root, args.slice(1), args[0].slice(REPO_FLAG.length))
  : take(root, args));

const MODES = {
  take: takeArgs,
  add: (root, args) => add(root, args),
  stale: (root, [repo]) => stale(root, repo),
  drop: (root) => drop(root),
};

/**
 * The command the hook runs: each mode's code, 64 for a call it does not take.
 * @param {string[]} argv `<mode> <root> [args...]`
 * @returns {Promise<number>}
 */
const main = async ([mode, root, ...args]) => {
  if (!root) {
    say('usage: take|add|stale|drop <root> [args]');
    return USAGE_CODE;
  }
  if (!Object.hasOwn(MODES, mode)) {
    say(`unknown mode ${mode} (take, add, stale or drop)`);
    return USAGE_CODE;
  }
  // Read here for its refusal alone: a step that waits for a lock would name another cause for it.
  lockTimeout(process.env);
  return MODES[mode](root, args);
};

if (require.main === module) {
  // Set the code, never process.exit(): exiting discards output still buffered for a pipe.
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => { process.exitCode = unreadPathStop(err); });
}

module.exports = {
  take, add, stale, drop, useSnapshot, sweepSnapshots, workingPaths,
};
