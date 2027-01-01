/**
 * workflow/lib/run-paths.js: where a detached run logs and locks, CJS: the
 * suite's, the supervised run's, the CI watch's, the ship's and a narrowed run's slot, keyed
 * by the root as `git rev-parse --show-toplevel` prints it, and the words its
 * keep-awake hold goes by; the slots a repo holds, the runs whose lock a check
 * answers for, a slot removed, and the record beside a lock of the test run it holds.
 * Usage: const { runPaths, testSlots, runsWhere, removeSlot } = require('./run-paths');
 *        const { logPathOf } = require('./run-paths');   (a log of any name, the command log's)
 */

const path = require('path');
const { ignored } = require('./git');
const { settingsAt } = require('./settings');
const { home } = require('./records');
const { slotsAt } = require('./run-lock');
const { removeHeld } = require('./held');
const { markerPath } = require('../../hooks/mods/markers.js');
const { logPlaceOf } = require('../../hooks/mods/commit-gate.js');

// Each run's lock, a marker folder, its log's name, and its kind in words.
const RUNS = {
  suite: { lock: 'claude-suite-lock', log: 'suite.log', words: 'Test run' },
  run: { lock: 'claude-run-lock', log: 'run.log', words: 'Supervised run' },
  ci: { lock: 'claude-ci-watch-lock', log: 'ci.log', words: 'CI watch' },
  test: { lock: 'claude-test-lock', log: 'test.log', words: 'Test run' },
  ship: { lock: 'claude-ship-lock', log: 'ship.log', words: 'Ship' },
};

/** A `logs.dir` that names no folder inside the repo; its message is the line that says so. */
class LogsDirError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LogsDirError';
  }
}

/**
 * Where a log goes (logPlaceOf): <name> in the log folder only when git
 * ignores it there, else the marker path `claude-<name>`, so a log never
 * changes the tree hash. An <id> ends the name in both places.
 */
const logPathOf = async (root, name, id) => {
  const place = logPlaceOf(settingsAt(root), name, id);
  if ('error' in place) throw new LogsDirError(place.error);
  return ignored(root, place.rel) ? `${root}/${place.rel}` : `${await markerPath(place.marker, root, home())}${place.suffix}`;
};

/**
 * A run's lock folder: the marker path of its lock, a narrowed run's ended
 * with `.<slot>` (an empty slot answers the slots' common base).
 * @param {string} root
 * @param {string} which `suite`, `run`, `ci`, `test` or `ship`
 * @param {number|string} [slot] the pid of a narrowed run's script-shell.js
 * @returns {Promise<string>}
 */
const lockPathOf = async (root, which, slot = '') => {
  const lock = await markerPath(RUNS[which].lock, root, home());
  return which === 'test' ? `${lock}.${slot}` : lock;
};

/**
 * A run in the words its keep-awake hold goes by: its kind and its folder's name, `Test run in workkit`.
 * @param {string} root
 * @param {string} which `suite`, `run`, `ci`, `test` or `ship`
 * @returns {string}
 */
const whatOf = (root, which) => `${RUNS[which].words} in ${path.basename(root)}`;

/**
 * A run's log and lock, and its words (whatOf).
 * @param {string} root
 * @param {string} which `suite`, `run`, `ci`, `test` or `ship`
 * @param {number|string} [slot] the pid of a `test` run's script-shell.js
 * @returns {Promise<{log: string, lock: string, what: string}>}
 * @throws {LogsDirError} a `logs.dir` outside the repo
 */
const runPaths = async (root, which, slot = '') => ({
  log: await logPathOf(root, RUNS[which].log, which === 'test' ? String(slot) : ''),
  lock: await lockPathOf(root, which, slot),
  what: whatOf(root, which),
});

/**
 * The pid of each narrowed run whose lock folder stands, live or not.
 * @param {string} root
 * @returns {Promise<string[]>}
 */
const testSlots = async (root) => slotsAt(await lockPathOf(root, 'test'));

/** The runs named by word, in the order a `workkit watch` with no name takes them. */
const NAMED = ['suite', 'run'];

/**
 * The lock of a run as `workkit watch` names it.
 * @param {string} root
 * @param {string} run `suite`, `run`, or a narrowed run's slot
 * @returns {Promise<string>}
 */
const lockOf = (root, run) => (NAMED.includes(run) ? lockPathOf(root, run) : lockPathOf(root, 'test', run));

/**
 * Each run whose lock <check> answers a pid for: suite, run, then each slot.
 * @param {string} root
 * @param {(lock: string) => number|null} check runHeld or runLive (lib/run-lock.js)
 * @returns {Promise<string[]>}
 */
const runsWhere = async (root, check) => {
  const found = [];
  for (const run of [...NAMED, ...await testSlots(root)]) {
    if (check(await lockOf(root, run)) !== null) found.push(run);
  }
  return found;
};

/**
 * The record beside a run's lock of the test run it holds, its id, until that
 * run is saved whole (lib/saved-runs.js reads and writes it).
 * @param {string} lock
 * @returns {string}
 */
const startOf = (lock) => `${lock}.start`;

/**
 * A narrowed run's log and its lock's records removed at its paths, at once, so
 * a process about to end still finishes it; each remove rides out another
 * saver's hold (removeHeld). The start record goes unchecked: a slot is named
 * by its own call's pid, so no other run records into it.
 * @param {{log: string, lock: string}} paths runPaths' answer for the slot
 */
const removeSlot = ({ log, lock }) => {
  for (const file of [log, `${lock}.done`, startOf(lock)]) removeHeld(file);
};

module.exports = {
  runPaths, whatOf, lockPathOf, testSlots, NAMED, lockOf, runsWhere, removeSlot, startOf, LogsDirError, logPathOf, RUNS,
};
