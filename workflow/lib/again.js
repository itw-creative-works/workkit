/**
 * workflow/lib/again.js: what a test run in a Claude session need not do again on exactly the same code, CJS, for npm's
 * script shell: a narrowed or a package's run already green is answered from the package record, and a root run after a
 * red one goes on with what is not green yet. The same code is the code's id and the seal (lib/seal.js), with no file and
 * no folder of it written on disk since (lib/code-files.js).
 * Usage: const { dropHanded, answered, watched, takeBack, goOn } = require('./lib/again');
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { isDeepStrictEqual } = require('util');
const { codeOf, writtenSince } = require('./code-files');
const { minuteOf } = require('./day');
const { gitIn } = require('./git');
const { filtered, narrowedTo } = require('./narrowed');
const { ownedTemp } = require('./owned-temp');
const { readOrNull } = require('./read');
const { dropPkgGreens, pkgGreens, suiteRecordPath } = require('./records');
const { sayAs } = require('./say');
const {
  changed, differing, sealOf, sealParts,
} = require('./seal');
const { treeId } = require('./tree-hash');
const { judgedAt, sessionJudges } = require('../../hooks/mods/gate.js');
const {
  readHead, begin, markRun, addMs, calledAlike,
} = require('../../packages/core/test/lib/done-suites.js');

// Set to `1` by whoever starts a run: everything runs.
const AGAIN = 'WORKKIT_TEST_AGAIN';
// The files a run hands the kit's runner: a root run's of what ended green on this code
// (packages/core/test/lib/done-suites.js), and any other's for the count of skipped cases.
const DONE = 'WORKKIT_TEST_DONE';
const SKIPS = 'WORKKIT_TEST_SKIPS';
// Set by a root run to its root, for all it starts.
const ROOT_RUN = 'WORKKIT_ROOT_RUN';

const say = sayAs('script-shell');

/** One of this file's variables, taken out of the environment, so no run this one starts reads it as its own. */
const taken = (name) => {
  const value = process.env[name];
  delete process.env[name];
  return value;
};

/** The files an outer run handed its own runner taken out of the environment: one that is not the kit's leaves them to every run its script starts. */
const dropHanded = () => {
  taken(DONE);
  taken(SKIPS);
};

/** Whether this process is part of a root run of <root>, which counts every package it runs itself. */
const inRootRun = (root) => process.env[ROOT_RUN] === root;

/** Whether an earlier run may stand for one in <root>: a Claude session's checks rule there, and nobody counts this run's cases. */
const mayStand = (root) => judgedAt(sessionJudges, process.env, root, readOrNull)
  && !process.env.CI && !process.env.WORKKIT_TEST_SUMMARY;

/** Whether <from> is a moment gone by: one still to come was read off another clock, so no file's time can be held against it. */
const isPast = (from) => from <= Date.now();

/** A package's id now; null when it cannot be taken, which the run that follows says. */
const idOf = (root, pkg) => {
  try {
    return treeId(root, pkg);
  } catch {
    return null;
  }
};

/**
 * Whether a run is answered from the package record, said in one line: each path it names was named in a run that ended
 * green on the code's id now, under the seal of now, and no file and no folder of the code was written on disk since that
 * run began. Where only the seal or what was written stands in the way, the run goes on after one line that names it.
 * @param {string} root the repo root
 * @param {string} pkg the package folder relative to the root, `.` the root
 * @param {string} script the text npm handed the shell
 * @returns {Promise<boolean>}
 */
const answered = async (root, pkg, script) => {
  if (taken(AGAIN) === '1' || inRootRun(root) || !mayStand(root) || filtered(script)) return false;
  const dir = path.join(root, pkg);
  const { paths, unread } = narrowedTo(dir, script);
  if (unread !== undefined) return false;
  // The id knows no file git ignores, so one named here, or a package in a folder it ignores, may have changed: only git's plain no (1) goes on.
  if (gitIn(dir, ['check-ignore', '--', '.', ...paths], { stdio: 'ignore' }).status !== 1) return false;
  const tree = idOf(root, pkg);
  const greens = tree && await pkgGreens(root, tree, pkg, paths);
  if (!greens || !greens.every(({ from }) => isPast(from))) return false;
  const code = codeOf(root, pkg);
  const now = sealParts(root, pkg, code);
  const since = minuteOf(new Date(Math.max(...greens.map(({ at }) => at))));
  const differ = [...new Set(greens.flatMap(({ seal }) => differing(seal, now)))];
  if (differ.length > 0) {
    say(`green on exactly this code since ${since}, but this differs from then or cannot be compared: ${differ.join(', ')}. So it runs.`);
    return false;
  }
  const written = writtenSince(root, code, Math.min(...greens.map(({ from }) => from)));
  if (written !== null) {
    say(`green on exactly this code since ${since}, but ${written} was written on disk since that run began. So it runs.`);
    return false;
  }
  const what = paths.length === 0 ? 'the whole package' : paths.join(', ');
  say(`already green on exactly this code since ${since}: ${what}. Nothing ran. To run it anyway: ${AGAIN}=1 npm test ...`);
  return true;
};

/**
 * A narrowed or a package's run watched, so its line in the package record can answer a later one: its seal taken before
 * the script, and a file handed to the runner for the count of skipped cases.
 * @param {string} root the repo root
 * @param {string} pkg the package folder relative to the root, `.` the root
 * @param {string} script the text npm handed the shell
 * @param {number} from when the run began, before its id was taken
 * @returns {{close: function(): void, mark: function(): ({from: number, at: number, seal: object}|null)}} `close()` once the script
 *   ended; `mark()` what a green run's line keeps, null for one that answers none: outside a session, under `--filter`, with a
 *   case skipped or no count told, which is another runner's, or with a seal that changed meanwhile, said in one line
 */
const watched = (root, pkg, script, from) => {
  if (!mayStand(root) || filtered(script)) return { close: () => {}, mark: () => null };
  const seal = sealParts(root, pkg);
  const file = `${ownedTemp('workkit-skips.')}${crypto.randomBytes(3).toString('hex')}`;
  let counts = [];
  process.env[SKIPS] = file;
  return {
    close: () => {
      counts = (readOrNull(file) ?? '').split('\n').filter(Boolean);
      fs.rmSync(file, { force: true });
      taken(SKIPS);
    },
    mark: () => {
      if (counts.length === 0 || counts.some((count) => count !== '0')) return null;
      const changes = changed(seal, sealParts(root, pkg));
      if (changes.length === 0) return { from, at: Date.now(), seal };
      say(`the run passed, but ${changes.join(', ')} changed during it, so a later run is not answered from this one`);
      return null;
    },
  };
};

/** The file of what the repo's root runs have ended on one code. */
const doneFile = async (root) => `${await suiteRecordPath(root)}.done`;

/** That file removed; asked for first, since rmSync throws where its folder is no folder. */
const dropDone = (file) => {
  if (fs.existsSync(file)) fs.rmSync(file, { force: true });
};

/**
 * What a run that ended red or was stopped takes back: the green lines of its paths on that code in the package record,
 * all of the package's after a whole run, a root run's too, or one given a word that cannot be read. One outside a root
 * run also ends the file the next root run would go on from, which may hold the same suites as green.
 * @param {string} root the repo root
 * @param {string} pkg the package folder relative to the root, '' the root suite
 * @param {string|null} tree the id hashed before the run, null when it could not be taken
 * @param {string} script the text npm handed the shell
 * @returns {Promise<void>}
 * @throws {Error} dropPkgGreens', or the file's failed removal
 */
const takeBack = async (root, pkg, tree, script) => {
  // narrowedTo names no paths for a whole run and for an unread word, and no paths is every line.
  if (tree !== null) await dropPkgGreens(root, tree, pkg || '.', narrowedTo(path.join(root, pkg), script).paths);
  if (!inRootRun(root)) dropDone(await doneFile(root));
};

/**
 * A root run's file of what ended green on exactly this code, handed to the script (WORKKIT_TEST_DONE): gone on with where
 * its head names this code and this seal and nothing of the code was written on disk since it began, no file and no folder,
 * else started empty, and marked with this run's start either way. A run that is whole is handed none.
 * @param {string} root the repo root
 * @param {string|null} tree the root's id, hashed before the run
 * @param {number} from when the run began, before that id was taken
 * @returns {Promise<{ms: number, doubt: function(): (string|null), isSealed: function(): boolean, keep: function(number): void, drop: function(): void}>}
 *   the milliseconds of the runs before this one; `doubt()`, why a green end does not stand for what it left out, null where it
 *   does; `isSealed()`, whether it has a file and still the seal it started on; `keep(ms)` leaves the file, this one's time added;
 *   `drop()` ends the file, an earlier run's too
 */
const goOn = async (root, tree, from) => {
  process.env[ROOT_RUN] = root;
  const file = await doneFile(root);
  const drop = () => dropDone(file);
  const whole = {
    ms: 0, doubt: () => null, isSealed: () => false, keep: () => {}, drop,
  };
  const again = taken(AGAIN) === '1';
  const code = tree !== null && mayStand(root) ? codeOf(root, '.') : null;
  const seal = code && sealOf(root, '.', code);
  if (seal === null) return whole;
  const held = again ? null : readHead(file);
  const isSame = held !== null && held.tree === tree && isDeepStrictEqual(held.seal?.parts, seal) && isPast(held.seal.from);
  const written = isSame ? writtenSince(root, code, held.seal.from) : null;
  if (written !== null) say(`${written} was written on disk since the root run before this one began, so everything runs`);
  const goesOn = isSame && written === null;
  try {
    if (goesOn) markRun(file);
    else begin(file, { tree, seal: { from, parts: seal } });
  } catch (err) {
    say(`what this run ends green cannot be noted, so it and a run after it run everything (${err.message})`);
    return whole;
  }
  process.env[DONE] = file;
  return {
    ms: goesOn ? held.ms : 0,
    doubt: () => {
      if (!goesOn) return null;
      if (readHead(file) === null) return 'the file that told what it may leave out is gone (a red run beside it ends it)';
      return calledAlike(file) ? 'its script runs the same suites twice, and what the first pass left out may only have been green in the other' : null;
    },
    isSealed: () => isDeepStrictEqual(seal, sealOf(root, '.')),
    keep: (ms) => addMs(file, ms),
    drop,
  };
};

module.exports = {
  dropHanded, answered, watched, takeBack, goOn,
};
