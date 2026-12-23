/**
 * workflow/lib/saved-runs.js: each test run's whole output saved in a log of
 * its own beside the repo's other logs, named by the start recorded beside its
 * lock once it launched, and the repo's newest KEPT_RUNS kept; and the
 * narrowed runs left behind cleared. CJS.
 * Usage: const { launchSaved, markStart, saveLeft, clearSlot, clearLeftSlots } = require('./saved-runs');
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('./run');
const {
  logPathOf, runPaths, lockPathOf, testSlots, removeSlot, startOf, RUNS,
} = require('./run-paths');
const { sweepSlots, dayOld } = require('./run-lock');
const { pidAlive } = require('./proc-state');
const { readOrNull, namesIn } = require('./read');
const { writeWhole } = require('./write');
const { whileHeld, removeHeld } = require('./held');
const { tempOf } = require('./temp');
const { SAVED_RUN, savedRunId, isSavedRun } = require('../../hooks/mods/workkit-guard.js');
const { chomp } = require('../../hooks/mods/text.js');

// How many saved test runs a repo keeps.
const KEPT_RUNS = 20;

/**
 * Where the test run <id> saves its whole output: a log of its own, placed as logPathOf places one.
 * @param {string} root
 * @param {string} id savedRunId's answer
 * @returns {Promise<string>}
 * @throws {LogsDirError} a `logs.dir` outside the repo
 */
const savedRunPath = (root, id) => logPathOf(root, SAVED_RUN, id);

// The id the record beside <lock> holds, '' with none.
const startedId = (lock) => chomp(readOrNull(startOf(lock)));

/**
 * The test run <id> recorded beside <lock> once it launched, so whichever call
 * reads its end saves it under its real start. The lock's folder is made if missing.
 * @param {string} lock
 * @param {string} id
 */
const markStart = (lock, id) => {
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  writeWhole(startOf(lock), `${id}\n`);
};

// Removes the saved runs in <saved>'s folder past the newest KEPT_RUNS, matched
// by its name less the id, so under the markers folder another repo's runs stay.
const rotate = (saved) => {
  const dir = path.dirname(saved);
  const name = path.basename(saved);
  const prefix = name.slice(0, name.lastIndexOf('.') + 1);
  const runs = fs.readdirSync(dir).filter((entry) => isSavedRun(entry, prefix)).sort();
  for (const entry of runs.slice(0, -KEPT_RUNS)) removeHeld(path.join(dir, entry));
};

/**
 * A run's <log> copied to <saved> through a temp file and a rename, then the
 * repo's saved runs past the newest KEPT_RUNS removed, each step riding out
 * another saver's hold (whileHeld). A log never written saves nothing; one gone at
 * the copy while <saved> stands was saved by another saver of the run, said
 * nothing. A filesystem error is one <say> line, so the run's own code stands.
 * @param {string} log
 * @param {string} saved savedRunPath's answer
 * @param {function(string): void} say the caller's one-line writer
 */
const saveRun = (log, saved, say) => {
  const tmp = tempOf(saved);
  try {
    if (!fs.existsSync(log)) return;
    fs.mkdirSync(path.dirname(saved), { recursive: true });
    try {
      whileHeld(() => fs.copyFileSync(log, tmp));
      whileHeld(() => fs.renameSync(tmp, saved));
    } catch (err) {
      fs.rmSync(tmp, { force: true });
      if (err.code === 'ENOENT' && fs.existsSync(saved)) return;
      throw err;
    }
    rotate(saved);
  } catch (err) {
    // A filesystem error has a code; any other is a bug of ours, and throws.
    if (err.code === undefined) throw err;
    say(`the run's log could not be saved to ${saved} (${err.message})`);
  }
};

// <paths>' log saved to <saved>, then with <done> the record beside its lock removed
// while it still names run <id>: a new run's markStart meanwhile keeps its record.
// The check is every try's, with no await between it and the remove.
const saveAs = (paths, id, saved, say, done) => {
  saveRun(paths.log, saved, say);
  if (done) removeHeld(startOf(paths.lock), { when: () => startedId(paths.lock) === id });
};

/**
 * The test run <id> saved to <saved> (saveRun) while the record beside its
 * lock names that run, so a stop before launch saves nothing; with `done`
 * the record goes, while a look keeps it for the save of the whole run. Sync,
 * so a process about to end finishes it.
 * @param {{log: string, lock: string}} paths runPaths' answer
 * @param {string} id the run's own, savedRunId's answer
 * @param {string} saved savedRunPath's answer for <id>
 * @param {function(string): void} say
 * @param {{done?: boolean}} [how]
 */
const saveStarted = (paths, id, saved, say, { done = true } = {}) => {
  if (startedId(paths.lock) === id) saveAs(paths, id, saved, say, done);
};

/**
 * The test run <paths> holds saved under the id recorded beside its lock, and
 * the record removed while it still names that run (saveAs): one a watch or a sweep found ended, or one no call saved,
 * found when its lock is taken again. A lock with no record saves nothing.
 * @param {string} root
 * @param {{log: string, lock: string}} paths runPaths' answer
 * @param {function(string): void} say
 * @returns {Promise<void>}
 */
const saveLeft = async (root, paths, say) => {
  const id = startedId(paths.lock);
  if (id !== '') saveAs(paths, id, await savedRunPath(root, id), say, true);
};

/**
 * A narrowed run's log saved (saveLeft), then its slot removed (removeSlot),
 * once a call has read its end (the lock is dropped already).
 * @param {string} root
 * @param {number|string} pid the slot's
 * @param {function(string): void} say
 * @returns {Promise<void>}
 */
const clearSlot = async (root, pid, say) => {
  const paths = await runPaths(root, 'test', pid);
  await saveLeft(root, paths, say);
  removeSlot(paths);
};

/**
 * The repo's narrowed runs left behind cleared (clearSlot): each whose lock
 * sweepSlots retires, then each live log over a day old (dayOld) with no lock
 * and no process of its own.
 * @param {string} root
 * @param {function(string): void} say
 * @returns {Promise<string[]>} the live logs cleared
 * @throws {LogsDirError} a `logs.dir` outside the repo
 */
const clearLeftSlots = async (root, say) => {
  const base = `${await logPathOf(root, RUNS.test.log, '')}.`;
  const prefix = path.basename(base);
  const left = await sweepSlots(await lockPathOf(root, 'test'));
  const locked = await testSlots(root);
  const loose = namesIn(path.dirname(base)).filter((name) => name.startsWith(prefix)).map((name) => name.slice(prefix.length))
    .filter((slot) => /^\d+$/.test(slot) && !left.includes(slot) && !locked.includes(slot) && dayOld(`${base}${slot}`) && !pidAlive(slot, spawnSync));
  const cleared = [...left, ...loose];
  for (const slot of cleared) await clearSlot(root, slot, say);
  return cleared.map((slot) => `${base}${slot}`);
};

/**
 * A test run launched and saved: its id (savedRunId, this call's start and pid) and its
 * saved log's path taken first, so the save after the launch is sync; then `launch(id)`,
 * which records the id once the run launched (markStart), and the save its end asks for.
 * @param {string} root
 * @param {{log: string, lock: string}} paths runPaths' answer
 * @param {function(string): Promise<object>} launch the run, handed its id; its answer is the end
 * @param {function(object): ({done: boolean}|null)} saveOf the done rule: null saves nothing, else saveStarted's `done`
 * @param {function(string): void} say
 * @returns {Promise<object>} launch's answer
 * @throws {LogsDirError} a `logs.dir` outside the repo
 */
const launchSaved = async (root, paths, launch, saveOf, say) => {
  const id = savedRunId(new Date(), process.pid);
  const saved = await savedRunPath(root, id);
  const end = await launch(id);
  const how = saveOf(end);
  if (how !== null) saveStarted(paths, id, saved, say, how);
  return end;
};

module.exports = {
  launchSaved, markStart, saveStarted, saveLeft, clearSlot, clearLeftSlots, savedRunPath,
};
