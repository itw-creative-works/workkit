/**
 * workflow/lib/run-paths.js: where a detached run logs and locks, CJS: the
 * suite's, the supervised run's, the CI watch's and a narrowed run's slot, keyed
 * by the root as `git rev-parse --show-toplevel` prints it; the slots a repo
 * holds, a slot removed, and the record beside a lock of the test run it holds.
 * Usage: const { runPaths, testSlots, removeSlot } = require('./run-paths');
 *        const { logPathOf } = require('./run-paths');   (a log of any name, the command log's)
 */

const { spawnSync } = require('./run');
const { settingsAt } = require('./settings');
const { home } = require('./records');
const { slotsAt } = require('./run-lock');
const { removeHeld } = require('./held');
const { markerPath } = require('../../hooks/mods/markers.js');
const { logPlaceOf } = require('../../hooks/mods/commit-gate.js');

// Each run's lock, a marker folder, and its log's name.
const RUNS = {
  suite: { lock: 'claude-suite-lock', log: 'suite.log' },
  run: { lock: 'claude-run-lock', log: 'run.log' },
  ci: { lock: 'claude-ci-watch-lock', log: 'ci.log' },
  test: { lock: 'claude-test-lock', log: 'test.log' },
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
  const ignored = spawnSync('git', ['-C', root, 'check-ignore', '-q', place.rel], { stdio: 'ignore', windowsHide: true }).status === 0;
  return ignored ? `${root}/${place.rel}` : `${await markerPath(place.marker, root, home())}${place.suffix}`;
};

/**
 * A run's lock folder: the marker path of its lock, a narrowed run's ended
 * with `.<slot>` (an empty slot answers the slots' common base).
 * @param {string} root
 * @param {string} which `suite`, `run`, `ci` or `test`
 * @param {number|string} [slot] the pid of a narrowed run's script-shell.js
 * @returns {Promise<string>}
 */
const lockPathOf = async (root, which, slot = '') => {
  const lock = await markerPath(RUNS[which].lock, root, home());
  return which === 'test' ? `${lock}.${slot}` : lock;
};

/**
 * A run's log and lock.
 * @param {string} root
 * @param {string} which `suite`, `run`, `ci` or `test`
 * @param {number|string} [slot] the pid of a `test` run's script-shell.js
 * @returns {Promise<{log: string, lock: string}>}
 * @throws {LogsDirError} a `logs.dir` outside the repo
 */
const runPaths = async (root, which, slot = '') => ({
  log: await logPathOf(root, RUNS[which].log, which === 'test' ? String(slot) : ''),
  lock: await lockPathOf(root, which, slot),
});

/**
 * The pid of each narrowed run whose lock folder stands, live or not.
 * @param {string} root
 * @returns {Promise<string[]>}
 */
const testSlots = async (root) => slotsAt(await lockPathOf(root, 'test'));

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
  runPaths, lockPathOf, testSlots, removeSlot, startOf, LogsDirError, logPathOf, RUNS,
};
