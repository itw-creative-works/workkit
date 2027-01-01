/**
 * workflow/awake/hold.js: the one ask that keeps this computer awake, for every Node program: each hold a file on the
 * machine's list, and the manager (awake/manager.js) started when none runs. A program that holds for long asks through
 * keepHeld, which asks again once the manager is gone. The command (awake/awake.js) asks through it for every other
 * program. A program outside the kit loads this file by path: its place, its names and their answers are a contract.
 * Usage: const { holdAwake, letSleep, keepHeld } = require('../awake/hold');
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('../lib/run');
const { readOrNull, readJsonOrNull, entriesIn } = require('../lib/read');
const { writeWhole } = require('../lib/write');
const { removeHeld } = require('../lib/held');
const { nativePath } = require('../lib/platform');
const { msOf } = require('../lib/bounded');
const { home } = require('../lib/records');
const { pidAlive } = require('../lib/proc-state');
const { procStart, runAlive, runId } = require('../lib/run-id');
const { startInBackground } = require('../lib/start-in-background');
const { canKeep } = require('./keep');
const {
  awakePaths, holdFile, holdFault, holdText, recordOf, runPid, sameAsk, isFresh, LOOK_MS, STALE_MS,
} = require('../../hooks/mods/awake.js');
const { awakeLog } = require('../../hooks/mods/log.js');

const MANAGER = path.join(__dirname, 'manager.js');

// What the manager takes from the variables of the program that asked: where its programs, the home and the temp folder
// are, what Windows needs to start a child, and the kit's own. No run, npm, git, Node or Claude Code variable is among them.
const MANAGER_VARS = [
  'PATH', 'HOME', 'USERPROFILE', 'TMPDIR', 'TEMP', 'TMP', 'LOCALAPPDATA', 'ComSpec', 'SystemRoot', 'PATHEXT',
  'WORKKIT_AWAKE_INTERVAL', 'WORKKIT_LOCK_TIMEOUT',
];

// The answer of an ask that does nothing: one turned off, or a system the kit keeps nothing awake on.
const NOT_HERE = { held: false, isSupported: false, why: null };

/**
 * The ms between two looks at the list.
 * @returns {number} WORKKIT_AWAKE_INTERVAL's, else LOOK_MS
 * @throws {Error} msOf's line for a value outside the rule
 */
const lookInterval = () => msOf(process.env, 'WORKKIT_AWAKE_INTERVAL', LOOK_MS);

/**
 * Whether a run still goes: runAlive's answer, but a process that runs and whose start does not read just now counts as
 * going. A `ps` that failed, or the Windows program being built anew, must neither end a hold nor start a second manager.
 * @param {string|undefined} run a run's id (runId)
 * @returns {boolean}
 */
const runGoes = (run) => {
  if (runAlive(run, spawnSync)) return true;
  const pid = runPid(run);
  if (!pidAlive(pid, spawnSync)) return false;
  const start = procStart(pid, spawnSync);
  return start === null || runId(pid, start) === run;
};

/**
 * The manager that runs, by its own record.
 * @param {string} dir the machine folder
 * @returns {string|null} its run (runId), null where none runs
 */
const managerRun = (dir) => {
  const run = readJsonOrNull(awakePaths(dir).state)?.run;
  return runGoes(run) ? run : null;
};

/**
 * One step of the manager started in the background, its output in the awake log, free of the program that asked: only
 * MANAGER_VARS of its variables, and the drive's root as its folder, so it never locks one somebody removes.
 * @param {'start'|'run'} step
 * @returns {Promise<string|null>} null once it has started, else why it could not
 * @throws {Error} for a log that cannot be opened
 */
const startManager = (step) => {
  const dir = path.resolve(home());
  const kept = MANAGER_VARS.filter((name) => process.env[name] !== undefined).map((name) => [name, process.env[name]]);
  const env = { ...Object.fromEntries(kept), WORKKIT_USER_DIR: dir };
  return startInBackground(awakeLog(dir), MANAGER, [step], { env, cwd: path.parse(process.execPath).root });
};

/**
 * The files of the holds on the list, in name order; a write's temp file is none.
 * @param {string} dir the machine folder
 * @returns {string[]} none for a folder that is not there
 * @throws {Error} the read error of a folder that cannot be read
 */
const holdFiles = (dir) => {
  const { holds } = awakePaths(dir);
  return entriesIn(holds).filter((entry) => entry.isFile() && entry.name.endsWith('.json')).map((entry) => path.join(holds, entry.name));
};

/** Each hold on the list as its owner's, one that changes nothing left as it is, and one the same owner asks anew keeping its first time. */
const putHolds = (dir, holds, owner) => {
  const run = runId(owner, procStart(owner, spawnSync));
  fs.mkdirSync(awakePaths(dir).holds, { recursive: true });
  for (const hold of holds) {
    const file = holdFile(dir, hold.id);
    const held = recordOf(readOrNull(file));
    const isMine = held !== null && held.owner === run;
    if (isMine && sameAsk(held, hold)) continue;
    writeWhole(file, holdText(hold, { owner: run, since: isMine ? held.since : Date.now() }));
  }
};

/**
 * A hold's id: its own, else the one name of a program's one hold.
 * @param {{id?: string}} hold
 * @param {number|string} owner the owner's process id
 * @returns {string}
 */
const idOf = (hold, owner) => hold.id ?? `run-${owner}`;

/**
 * Ask that this computer stays awake until each hold is let go or over: its file written, then the manager looked for,
 * and started where none runs, never waited for. That order loses no hold: the manager gives up its record and its lock
 * before its last look at the list, so it sees the file, or this ask sees no manager.
 * @param {object[]} holds `{ id?, what, until?, quiet?, screen?, strict? }` each (docs: workflow/README.md, `awake/`)
 * @param {{owner?: number}} [options] the process each hold ends with, this one by default
 * @returns {Promise<{held: boolean, isSupported: boolean, why: string|null}>} `held`: on the list, with a manager running
 *   or started; `why`: a line for a person when it is not, null for an ask turned off or a system that cannot hold
 * @throws {TypeError} a hold with a fault (holdFault)
 */
const holdAwake = async (holds, { owner = process.pid } = {}) => {
  const asked = holds.map((hold) => ({ ...hold, id: idOf(hold, owner) }));
  const fault = asked.map(holdFault).find((each) => each !== null);
  if (fault !== undefined) throw new TypeError(`holdAwake: ${fault}`);
  if (process.env.WORKKIT_AWAKE === 'off' || !canKeep(process.platform)) return NOT_HERE;
  const dir = home();
  try {
    putHolds(dir, asked, owner);
    const why = managerRun(dir) === null ? await startManager('start') : null;
    return { held: why === null, isSupported: true, why: why && `the keep-awake manager could not start: ${why}` };
  } catch (err) {
    // What the disk refused, never a fault of this code.
    if (err.code === undefined) throw err;
    return { held: false, isSupported: true, why: `could not write the keep-awake list in ${nativePath(dir)}: ${err.message}` };
  }
};

/**
 * Let holds go: their files removed, the manager's next look taking them off. One that is not there is let go already.
 * @param {string[]} ids
 * @throws {Error} a file that would not go
 */
const letSleep = (ids) => {
  for (const id of ids) removeHeld(holdFile(home(), id));
};

/** The change time of the manager's record in ms, its sign of life; null where none can be read. */
const beatOf = (dir) => {
  try {
    return fs.statSync(awakePaths(dir).state).mtimeMs;
  } catch {
    return null;
  }
};

/**
 * holdAwake for this program's one hold, looked after while the program runs: every STALE_MS one stat of the manager's
 * record, and the ask again once its sign of life is older than that. The timer never keeps the program open.
 * @param {object} hold holdAwake's
 * @returns {Promise<{held: boolean, isSupported: boolean, why: string|null, letGo: function(): void}>} holdAwake's answer,
 *   and `letGo`, which ends the looks and lets the hold go, and never throws
 * @throws {TypeError} holdAwake's
 */
const keepHeld = async (hold) => {
  // The manager's three looks, whatever apart they are.
  const staleMs = lookInterval() * (STALE_MS / LOOK_MS);
  const answer = await holdAwake([hold]);
  if (!answer.isSupported) return { ...answer, letGo: () => {} };
  const timer = setInterval(() => {
    // Whatever an ask does, the program goes on, and the next look asks again.
    if (!isFresh(beatOf(home()), Date.now(), staleMs)) holdAwake([hold]).catch(() => {});
  }, staleMs);
  timer.unref();
  const letGo = () => {
    clearInterval(timer);
    try {
      letSleep([idOf(hold, process.pid)]);
    } catch { /* the hold ends with this program all the same */ }
  };
  return { ...answer, letGo };
};

module.exports = {
  holdAwake, letSleep, keepHeld, lookInterval, runGoes, managerRun, startManager, holdFiles, idOf,
};
