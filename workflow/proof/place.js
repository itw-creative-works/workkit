/**
 * workflow/proof/place.js: the place a red proof's command runs in, CJS: a
 * worktree of HEAD filled from the claim's snapshot (copyPlace) or with the
 * named paths as HEAD has them (headPlace), or the live tree with the named
 * paths swapped for the snapshot's or HEAD's (livePlace). Each sets its
 * restore on the job before its first step, so a stop mid-build undoes it.
 * Usage: const { copyPlace, headPlace, livePlace, pathsAtTake, pathsSinceTake, givenIn, isNamed } = require('./place');
 */

const fs = require('fs');
const path = require('path');
const { gitIn } = require('../lib/git');
const { present } = require('../lib/read');
const { isDir } = require('../lib/lock');
const { sayAs, writeErr } = require('../lib/say');
const {
  fillCopy, fillIgnored, copyEntry, heldModules, checkOut, worktreeAdd, worktreeRemove, stillListed,
} = require('../lib/tree-copy');
const { StuckLink, removeCopy } = require('../lib/remove-copy');
const { chomp } = require('../../hooks/mods/text.js');

// A job is red.js's: root, snap (null under --head), head, tmp, here, prefix, named,
// paths, pathsAtTake and pathsSinceTake (NUL-separated, the last two none under --head), fail(line)
// and spelled(path); the place sets its restore on it, and the restore its stuck.

const say = sayAs('red-proof');

/** Whether `p` is a real folder, never a link to one. */
const realDir = (p) => {
  try {
    return fs.lstatSync(p).isDirectory();
  } catch {
    return false;
  }
};

/**
 * Whether a root-relative path is named, or lies in a named folder; the root
 * names everything. red.js's load check reads it too.
 * @param {string[]} named the named paths, `''` the root
 * @param {string} rel
 * @returns {boolean}
 */
const isNamed = (named, rel) => named.some((n) => n === '' || rel === n || rel.startsWith(`${n}/`));

/** A NUL-separated list's paths, the empty ones dropped. */
const entriesOf = (bytes) => Buffer.from(bytes).toString().split('\0').filter(Boolean);

/** `from` moved to `to`, across devices by a copy and a removal. */
const move = (from, to) => {
  try {
    fs.renameSync(from, to);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    copyEntry(from, to);
    removeCopy(from);
  }
};

/** `step()`, a file step that calls no stop itself, or the stop `line` when it throws. */
const attempt = (job, line, step) => {
  try {
    return step();
  } catch {
    return job.fail(line);
  }
};

/** The stop for a snapshot whose head or paths cannot be read. */
const noRecord = (job) => job.fail(`the snapshot at ${job.spelled(job.snap)} records no head or no paths`);

/**
 * The snapshot's `paths`, the run's one read of it.
 * @param {object} job red.js's job
 * @returns {Buffer} NUL-separated, as the take wrote it; the stop when it cannot be read
 */
const pathsAtTake = (job) => {
  try {
    return fs.readFileSync(path.join(job.snap, 'paths'));
  } catch {
    return noRecord(job);
  }
};

/**
 * The paths the commits since the snapshot's `head` changed, the run's one read
 * of both: the snapshot holds an older version of each than HEAD does.
 * @param {object} job red.js's job
 * @returns {Buffer} NUL-separated; the stop when the head cannot be read or git cannot list them
 */
const pathsSinceTake = (job) => {
  let head = '';
  try {
    head = chomp(fs.readFileSync(path.join(job.snap, 'head'), 'utf8'));
  } catch {
    // A missing head is the line below.
  }
  if (!head) noRecord(job);
  const since = gitIn(job.root, ['diff', '--name-only', '--no-renames', '-z', head, 'HEAD'], { stdio: ['ignore', 'pipe', 'inherit'] });
  if (since.status !== 0) job.fail(`could not list the files changed since the snapshot's commit ${head}`);
  return since.stdout;
};

/**
 * The named paths as given whose root-relative spelling (job.named, in the same
 * order) one of the snapshot's lists (job.pathsAtTake, job.pathsSinceTake)
 * holds, itself or a path under it. The root counts when the list holds anything.
 * @param {object} job red.js's job, its named paths read
 * @param {Buffer} list NUL-separated
 * @param {string[]} given the named paths as the caller gave them
 * @returns {string[]} those of `given`, in order
 */
const givenIn = (job, list, given) => {
  const held = entriesOf(list);
  return given.filter((_, i) => held.some((rel) => isNamed([job.named[i]], rel)));
};

/**
 * HEAD's entries, files and folders, under the root-relative paths `rels`,
 * from one `git ls-tree`; the folders above them, which `-t` lists too, left out.
 * @param {string} root
 * @param {string[]} rels none answers an empty set
 * @returns {Set<string>} root-relative as git spells them
 * @throws {Error} git could not list them
 */
const headTree = (root, rels) => {
  if (rels.length === 0) return new Set();
  const listed = gitIn(root, ['ls-tree', '-r', '-t', '-z', '--name-only', 'HEAD', '--', ...rels], { stdio: ['ignore', 'pipe', 'inherit'] });
  if (listed.status !== 0) throw new Error('git ls-tree failed');
  return new Set(entriesOf(listed.stdout).filter((rel) => isNamed(rels, rel)));
};

/** HEAD's entries under the named paths (headTree), or the stop when git cannot list them. */
const headEntries = (job) => attempt(job, 'could not list HEAD\'s entries under the named paths', () => headTree(job.root, job.named.filter(Boolean)));

/**
 * Every entry under the named folder `top` in the copy that its source lacks
 * removed, `rel` the folder walked and `has(sub)` whether the source holds
 * `sub`; a package's node_modules there is left whole.
 */
const trimNamed = (job, copy, top, rel, held, has) => {
  const names = attempt(job, `could not list ${top} in the copy`, () => fs.readdirSync(path.join(copy, rel)));
  for (const name of names) {
    const sub = `${rel}/${name}`;
    if (held.includes(sub)) continue;
    if (!has(sub)) {
      attempt(job, `could not clear ${sub} in the copy`, () => removeCopy(path.join(copy, sub)));
    } else if (realDir(path.join(copy, sub))) {
      trimNamed(job, copy, top, sub, held, has);
    }
  }
};

/**
 * Each named path made exactly its source's, whatever the copy holds there:
 * absent when `has` denies it, and a named folder loses each entry the source
 * lacks (the package node_modules the fill linked stay). The root is left whole.
 */
const matchNamed = (job, copy, has) => {
  const held = attempt(job, `could not list the package node_modules folders of ${job.spelled(job.root)}`, () => heldModules(job.root));
  for (const rel of job.named.filter(Boolean)) {
    if (!has(rel)) {
      attempt(job, `could not clear ${rel} in the copy`, () => removeCopy(path.join(copy, rel)));
    } else if (realDir(path.join(copy, rel))) {
      trimNamed(job, copy, rel, rel, held, has);
    }
  }
};

/** Every changed path that is not named given its live version in the copy, or removed where the live tree lacks it. */
const layLive = (job, copy, changed) => {
  for (const rel of changed) {
    if (isNamed(job.named, rel)) continue;
    const live = path.join(job.root, rel);
    const at = path.join(copy, rel);
    // A file turned folder: its files arrive on their own lines, into the folder.
    if (realDir(live)) {
      if (realDir(at)) continue;
      attempt(job, `could not make the folder ${rel} in the copy`, () => {
        removeCopy(at);
        fs.mkdirSync(at, { recursive: true });
      });
      continue;
    }
    attempt(job, `could not clear ${rel} in the copy`, () => removeCopy(at));
    if (!present(live)) continue;
    attempt(job, `could not make the folder for ${rel} in the copy`, () => fs.mkdirSync(path.dirname(at), { recursive: true }));
    attempt(job, `could not copy ${rel} into the copy`, () => copyEntry(live, at));
  }
};

/**
 * A detached worktree of HEAD at `dir`, nothing checked out; its removal is
 * the job's restore, set before the add. A link in it that will not unlink
 * leaves it whole, the error on `job.stuck` for red.js's finish.
 * @returns {function(): boolean} the restore
 */
const addWorktree = (job, dir) => {
  let added = false;
  const restore = () => {
    try {
      if (added && !worktreeRemove(job.root, dir)) {
        say(stillListed(job.spelled(dir), job.spelled(job.root)));
      }
    } catch (err) {
      if (!(err instanceof StuckLink)) throw err;
      job.stuck = err;
    }
    added = false;
    return true;
  };
  job.restore = restore;
  try {
    worktreeAdd(job.root, dir);
  } catch (err) {
    job.fail(`could not add a worktree of HEAD at ${job.spelled(dir)}: ${err.message}`);
  }
  added = true;
  return restore;
};

/** The copy's worktree with HEAD checked out whole, and its index as HEAD has it, so git in the copy reads its files against HEAD. */
const headFloor = (job, copy) => {
  const restore = addWorktree(job, copy);
  if (!checkOut(copy, 'HEAD')) job.fail('could not check HEAD out into the copy');
  return restore;
};

/** The caller's folder in the copy, a stop when the copy holds none. */
const entered = (job, copy) => {
  const dir = path.join(copy, job.prefix);
  if (!isDir(dir)) job.fail(`could not enter ${job.prefix || 'the root'} in the copy: HEAD and the working diff hold nothing there`);
  return dir;
};

/**
 * A detached worktree of HEAD in the run folder: HEAD checked out as the
 * floor, filled from the snapshot, each named path exactly the snapshot's, and
 * every other path changed since the snapshot live.
 * @param {object} job red.js's job
 * @returns {{dir: string, restore: function(): boolean}} the caller's folder in the copy; restore removes the worktree
 */
const copyPlace = (job) => {
  const copy = `${job.tmp}/copy`;
  // HEAD as the floor, so a tracked file the snapshot lacks is HEAD's.
  const restore = headFloor(job, copy);
  const { pathsAtTake: then, pathsSinceTake: since } = job;
  // The paths the claim's working diff and the commits since name are cleared
  // first, so the fill lays each down on a clean spot even where it changed
  // between file and folder.
  for (const rel of entriesOf(Buffer.concat([then, since]))) {
    attempt(job, `could not clear ${rel} in the copy`, () => removeCopy(path.join(copy, rel)));
  }
  try {
    fillCopy(path.join(job.snap, 'tree'), job.root, copy);
  } catch (err) {
    job.fail(`could not fill the copy from the snapshot at ${job.spelled(job.snap)}: ${err.message}`);
  }
  matchNamed(job, copy, (rel) => present(path.join(job.snap, 'tree', rel)));
  // Every path changed since the snapshot, from three lists: the working diff
  // now, the one at the snapshot, and the commits since its HEAD.
  layLive(job, copy, [...new Set(entriesOf(Buffer.concat([job.paths, then, since])))].sort());
  return { dir: entered(job, copy), restore };
};

/**
 * The copy under --head, a detached worktree of HEAD in the run folder, no
 * snapshot read: HEAD checked out as the floor, every path of the working diff
 * that is not named live, the live tree's gitignored files filled in (each
 * package's node_modules linked), then each named path exactly HEAD's.
 * @param {object} job red.js's job
 * @returns {{dir: string, restore: function(): boolean}} as copyPlace's
 */
const headPlace = (job) => {
  const copy = `${job.tmp}/copy`;
  const restore = headFloor(job, copy);
  layLive(job, copy, entriesOf(job.paths));
  try {
    fillIgnored(job.root, copy);
  } catch (err) {
    if (err.cause) writeErr(`${err.cause.message}\n`);
    job.fail(err.message);
  }
  const tree = headEntries(job);
  matchNamed(job, copy, (rel) => tree.has(rel));
  return { dir: entered(job, copy), restore };
};

/**
 * The folder --live --head takes each named path's version from: a detached
 * worktree of HEAD at `<run>/head` with only the named paths checked out. Its
 * removal is the job's restore until livePlace's takes it over.
 * @param {object} job red.js's job
 * @returns {string} the worktree's folder
 */
const headSource = (job) => {
  const dir = `${job.tmp}/head`;
  addWorktree(job, dir);
  const tree = headEntries(job);
  // An entry no other entry lies under is a file: git holds no empty folder.
  const parents = new Set([...tree].map((rel) => path.posix.dirname(rel)));
  const files = [...tree].filter((rel) => !parents.has(rel)).map((rel) => `${rel}\0`).join('');
  const git = (args) => gitIn(dir, args, { input: files, stdio: ['pipe', 'ignore', 'inherit'] }).status === 0;
  if (!git(['read-tree', 'HEAD']) || !git(['checkout-index', '-f', '-z', '--stdin'])) {
    job.fail(`could not check the named paths out of HEAD into ${job.spelled(dir)}`);
  }
  return dir;
};

/**
 * The live tree with each named path's live version moved under the run
 * folder's `live/` and its source's version put in its place (none where the
 * source lacks it): headSource's worktree under --head, else the snapshot's
 * tree/. Restore puts every live version back, once, then removes that worktree,
 * and `live/` once every version is back.
 * @param {object} job red.js's job
 * @returns {{dir: string, restore: function(): boolean}} the caller's own folder; restore answers false when a path could not be put back
 */
const livePlace = (job) => {
  const from = job.head ? headSource(job) : path.join(job.snap, 'tree');
  const swapped = [];
  const before = job.restore;
  const whose = job.head ? 'HEAD\'s' : 'the snapshot\'s';
  let restored = false;
  const restore = () => {
    if (restored) return true;
    restored = true;
    let whole = true;
    for (const { rel, made, absent } of [...swapped].reverse()) {
      const kept = path.join(job.tmp, 'live', rel);
      const at = path.join(job.root, rel);
      const back = present(kept);
      if (!back && !absent) continue;
      try {
        removeCopy(at);
        if (back) move(kept, at);
        else if (made) removeCopy(made);
      } catch {
        say(back
          ? `could not put ${rel} back; its live version is at ${job.spelled(job.tmp)}/live/${rel}`
          : `could not remove ${rel}, which the live tree lacks`);
        whole = false;
      }
    }
    if (before) before();
    // Every live version is back, so live/ holds only empty folders: it goes, and
    // a run folder kept for a stuck link is the sweep's to retry (lib/proof-dir.js).
    if (whole) removeCopy(path.join(job.tmp, 'live'));
    return whole;
  };
  job.restore = restore;
  const held = attempt(job, `could not list the package node_modules folders of ${job.spelled(job.root)}`, () => heldModules(job.root));
  for (const rel of job.named) {
    if (rel && realDir(path.join(job.root, rel)) && held.some((h) => h === rel || h.startsWith(`${rel}/`))) {
      job.fail(`--live cannot name a folder holding node_modules: ${rel}; name the files instead`);
    }
  }
  for (const rel of job.named) {
    if (!rel) job.fail('--live cannot swap the repo root; name the source paths');
    if (job.named.some((n) => rel.startsWith(`${n}/`)) || swapped.some((s) => s.rel === rel)) continue;
    const at = path.join(job.root, rel);
    // The first folder the swap makes, so restore removes it again; none when the parent stands.
    let top = at;
    while (!isDir(path.dirname(top))) top = path.dirname(top);
    const step = { rel, made: top === at ? '' : top, absent: !present(at) };
    swapped.push(step);
    if (!step.absent) {
      attempt(job, `could not move the live ${rel} aside`, () => {
        fs.mkdirSync(path.dirname(path.join(job.tmp, 'live', rel)), { recursive: true });
        move(at, path.join(job.tmp, 'live', rel));
      });
    }
    const theirs = path.join(from, rel);
    if (!present(theirs)) continue;
    attempt(job, `could not put ${whose} ${rel} in place`, () => {
      fs.mkdirSync(path.dirname(at), { recursive: true });
      copyEntry(theirs, at);
    });
  }
  if (!isDir(job.here)) job.fail(`could not enter ${job.spelled(job.here)} with ${whose} paths in place`);
  return { dir: job.here, restore };
};

module.exports = {
  copyPlace, headPlace, livePlace, pathsAtTake, pathsSinceTake, givenIn, isNamed,
};
