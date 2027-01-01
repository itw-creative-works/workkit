/**
 * workflow/awake/manager.js: the one program that keeps this computer awake, for as long as the list holds anything. It
 * looks at the list every LOOK_MS, takes off each hold that is over, keeps the system's keep-awake program (awake/keep.js)
 * at what the rest ask for, and ends that program and itself once nothing stands. `start` starts `run` in the background
 * and ends, so the manager has no living parent.
 * Usage: node manager.js start | run   (workflow/awake/hold.js starts it)
 */

const fs = require('fs');
const path = require('path');
const { setTimeout: sleep } = require('timers/promises');
const { spawnSync } = require('../lib/run');
const { sayAs, writeOut } = require('../lib/say');
const { errorStop } = require('../lib/platform');
const {
  readOrNull, readIfThere, readJsonOrNull, gone, filesUnder,
} = require('../lib/read');
const { writeWhole } = require('../lib/write');
const { tempOf } = require('../lib/temp');
const { whileHeld, removeHeld } = require('../lib/held');
const { home } = require('../lib/records');
const { pidAlive } = require('../lib/proc-state');
const { ownRun, procStart } = require('../lib/run-id');
const { END_SIGNALS } = require('../lib/detach');
const {
  takeLock, dropLock, lockTimeout, retireJudged, lockMark, markPid,
} = require('../lib/lock');
const { keeperOf } = require('./keep');
const {
  lookInterval, runGoes, managerRun, startManager, holdFiles,
} = require('./hold');
const {
  awakePaths, recordOf, runPid, isQuiet, overWhy, wantOf,
} = require('../../hooks/mods/awake.js');
const { awakeLog, cutLog, scriptShellExeOf } = require('../../hooks/mods/log.js');
const { parseJson } = require('../../hooks/mods/settings.js');

const USAGE_CODE = 64;
const NAME = 'awake';

// How many looks pass before a keep-awake program that could not hold is tried again: once a minute.
const RETRY_LOOKS = 6;

// How many looks an owner known by its process id alone gets before it is asked for in full again: five minutes. A zero
// signal answers for one that ended and that nobody collected, and for a later process that took its id.
const FULL_LOOKS = 30;

// The wait between two tries for the manager's turn.
const TURN_MS = 100;

const tell = sayAs(NAME);

/** One line in the log, which this program's stdout is; a full disk never ends the manager. */
const say = (text) => {
  try {
    writeOut(`${new Date().toISOString()} ${text}\n`);
  } catch { /* the holds matter more than their lines */ }
};

// The starter of a look, which starts nothing: pidAlive's zero signal answers alone, without the `ps` it asks on a Mac.
const startsNothing = () => ({});

/** The newest change of a hold's quiet files in ms, a folder counting by its newest file; 0 for none there. */
const newestChange = (paths) => {
  const files = paths.flatMap((at) => {
    const stat = fs.statSync(at, { throwIfNoEntry: false });
    // filesUnder walks no link, so a linked folder is read by its own path.
    return stat?.isDirectory() ? filesUnder(fs.realpathSync(at)) : [at];
  });
  return files.reduce((newest, file) => Math.max(newest, fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0), 0);
};

/**
 * A hold's file taken off the list, but never a new hold the same id was given since <judged> was read: the file is
 * renamed first and read again, and one that holds another text is put back, unless a newer file stands there already.
 * @param {string} file
 * @param {string} judged the text that was found over
 * @returns {string|null} null once it is off the list, else the text that stands there
 * @throws {Error} a file that could not be renamed, read, put back or removed
 */
const takeOff = (file, judged) => {
  const aside = tempOf(file);
  try {
    whileHeld(() => fs.renameSync(file, aside));
  } catch (err) {
    if (gone(err)) return null;
    throw err;
  }
  const isJudged = whileHeld(() => fs.readFileSync(aside, 'utf8')) === judged;
  try {
    if (!isJudged) whileHeld(() => fs.copyFileSync(aside, file, fs.constants.COPYFILE_EXCL));
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }
  removeHeld(aside);
  return isJudged ? null : readIfThere(file);
};

/** One file of the list as the manager knows it; what it knew of the same owner's hold there goes on. */
const entryOf = (text, before) => {
  const record = recordOf(text);
  const isSameOwner = record !== null && before?.record?.owner === record.owner;
  return {
    text, record, over: null, fullIn: isSameOwner ? before.fullIn : 0, newest: isSameOwner ? before.newest : record?.since,
  };
};

/** Why an entry is over, null while it stands. It starts a program only at a look that asks for its owner in full. */
const whyOver = (entry) => {
  const { text, record } = entry;
  if (text.trim() === '') return 'let go';
  if (record === null) return 'it does not read as a hold';
  const isFull = entry.fullIn === 0;
  const isOwnerAlive = isFull ? runGoes(record.owner) : pidAlive(runPid(record.owner), startsNothing);
  entry.fullIn = (isFull ? FULL_LOOKS : entry.fullIn) - 1;
  const now = Date.now();
  // Read only once what is known of them would end the hold: a folder of thousands of files is a slow read.
  if (isOwnerAlive && isQuiet(record, now, entry.newest)) entry.newest = Math.max(entry.newest, newestChange(record.quiet.paths));
  return overWhy(record, { now, isOwnerAlive, lastChange: entry.newest });
};

/**
 * The list over the manager's life.
 * @param {string} dir the machine folder
 * @returns {function(string[]): object[]} one look: the records that stand, every hold that is over taken off. What went
 *   wrong is added to the given list, and what the look could not read stands as the look before left it.
 */
const listOf = (dir) => {
  // Each file of the last look, by its path.
  let known = new Map();

  const readList = (errors) => {
    const next = new Map();
    for (const file of holdFiles(dir)) {
      const before = known.get(file);
      try {
        const text = readIfThere(file);
        if (text !== null) next.set(file, before?.text === text ? before : entryOf(text, before));
      } catch (err) {
        errors.push(err.message);
        if (before !== undefined) next.set(file, before);
      }
    }
    return next;
  };

  /** One file judged, and taken off where it is over: the entry the list goes on with, null for none. */
  const judged = (file, entry) => {
    const why = entry.over ?? whyOver(entry);
    if (why === null) return entry;
    if (entry.over === null && entry.record !== null) say(`dropped ${entry.record.id}: ${why}`);
    // Kept as over, so one whose file will not go holds nothing and is said once.
    entry.over = why;
    const left = takeOff(file, entry.text);
    return left === null ? null : entryOf(left, entry);
  };

  return (errors) => {
    let next = known;
    try {
      next = readList(errors);
    } catch (err) {
      errors.push(err.message);
    }
    // Gone or emptied since the last look; an emptied file is taken off below.
    for (const [file, { record, over }] of known) {
      if (over === null && record !== null && !next.get(file)?.record) say(`dropped ${record.id}: let go`);
    }
    for (const [file, entry] of [...next]) {
      if (!known.has(file) && entry.record !== null) say(`took ${entry.record.id}: ${entry.record.what}`);
      try {
        const stands = judged(file, entry);
        if (stands === null) next.delete(file);
        else next.set(file, stands);
      } catch (err) {
        errors.push(err.message);
      }
    }
    known = next;
    return [...known.values()].filter(({ record, over }) => record !== null && over === null).map(({ record }) => record);
  };
};

/**
 * Whether a lock's holder is a later process that only took over the id its mark names, which holds no start: the id of
 * the manager's record, whose run is gone, or one whose process started after the mark was written.
 * @param {string} at the lock
 * @param {string|undefined} goneRun the run the manager's record names, none without a record
 * @returns {boolean} false for a mark that names no process, or a start that does not read
 */
const isTakenOver = (at, goneRun) => {
  const mark = lockMark(at);
  const pid = markPid(mark);
  if (pid === null) return false;
  if (goneRun !== undefined && pid === runPid(goneRun)) return true;
  const start = procStart(pid, spawnSync);
  // A Mac's words are in UTC without saying so.
  const startedMs = Date.parse(/Z$/.test(start) ? start : `${start} UTC`);
  return startedMs > fs.statSync(path.join(at, mark), { throwIfNoEntry: false })?.mtimeMs;
};

/**
 * This process's turn as the one manager: the lock taken, or none once another manager runs, or after the whole wait
 * with none running, which the log says.
 * @param {string} dir the machine folder
 * @param {function(): boolean} isStopped whether this process was told to end
 * @returns {Promise<boolean>}
 */
const takeTurn = async (dir, isStopped) => {
  const { lock, state } = awakePaths(dir);
  const last = Date.now() + lockTimeout(process.env);
  for (;;) {
    const run = readJsonOrNull(state)?.run;
    if (runGoes(run)) return false;
    await retireJudged(lock, (at) => isTakenOver(at, run));
    // One try at a time, since a manager may start meanwhile. The last takes the whole wait: only that clears a lock
    // folder whose taker ended before it left its mark.
    const isLast = Date.now() >= last;
    if (await takeLock(lock, isLast ? {} : { deadline: 0 })) return true;
    if (isLast && managerRun(dir) === null) say(`the manager gave up, since it could not take its lock ${lock} (held by process ${markPid(lockMark(lock)) ?? 'unknown'})`);
    if (isLast || isStopped()) return false;
    await sleep(TURN_MS);
  }
};

/**
 * The manager: its turn taken, then a look every interval until nothing stands or a signal comes. Its end gives up its
 * record, then its lock, and only then looks at the list once more, so a hold asked meanwhile sends it back to the lock.
 * @returns {Promise<number>} 0
 * @throws {Error} msOf's line for a WORKKIT_AWAKE_INTERVAL or WORKKIT_LOCK_TIMEOUT outside the rule
 */
const run = async () => {
  const dir = home();
  const { state, lock } = awakePaths(dir);
  const interval = lookInterval();
  const own = ownRun(spawnSync);
  const since = Date.now();
  const stop = new AbortController();
  const isStopped = () => stop.signal.aborted;
  for (const signal of END_SIGNALS) process.on(signal, () => stop.abort());
  const look = listOf(dir);
  const keeper = keeperOf({ shellExe: scriptShellExeOf({ WORKKIT_USER_DIR: dir }), retryMs: interval * RETRY_LOOKS, say });
  // What the holds ask for since the last look that read them, null for none.
  let want = null;
  let saidErrors = '';

  const recordText = () => `${JSON.stringify({
    run: own, since, want, fault: keeper.fault(),
  }, null, 2)}\n`;

  // The sign of life: the record as it is now, or its change time alone. False once the record names another manager
  // that runs, as one started after the folder was removed and made anew under this one.
  const signOfLife = () => {
    const text = recordText();
    const held = readOrNull(state);
    const named = parseJson(held)?.run;
    if (named !== own && runGoes(named)) return false;
    const now = new Date();
    if (held === text) fs.utimesSync(state, now, now);
    else writeWhole(state, text);
    return true;
  };

  /** One look and what follows from it: whether to go on. An error is one line while it stays the same, and ends nothing. */
  const lookOnce = async () => {
    const errors = [];
    let isManager = true;
    try {
      want = wantOf(look(errors));
      if (want !== null) {
        await keeper.keep(want);
        isManager = signOfLife();
      }
    } catch (err) {
      errors.push(err.message);
    }
    const said = errors.join('; ');
    if (said !== '' && said !== saidErrors) say(`a look went wrong: ${said}`);
    saidErrors = said;
    return want !== null && isManager;
  };

  while (!isStopped() && await takeTurn(dir, isStopped)) {
    try {
      writeWhole(state, recordText());
      const log = readOrNull(awakeLog(dir)) ?? '';
      if (cutLog(log) !== log) fs.writeFileSync(awakeLog(dir), cutLog(log));
    } catch (err) {
      say(`the manager could not write its files: ${err.message}`);
    }
    say(`the manager runs (process ${process.pid})`);
    while (await lookOnce() && !isStopped()) await sleep(interval, null, { signal: stop.signal }).catch(() => {});
    await keeper.end();
    try {
      removeHeld(state, { when: () => readJsonOrNull(state)?.run === own });
    } catch (err) {
      say(`the manager could not remove its record: ${err.message}`);
    }
    dropLock(lock);
    say(`the manager ended (process ${process.pid})`);
    if (isStopped() || look([]).length === 0) break;
  }
  return 0;
};

/**
 * The manager started in the background, never waited for.
 * @returns {Promise<number>} 0, or 1 when it could not start
 */
const start = async () => {
  const why = await startManager('run');
  if (why !== null) tell(`the manager could not start: ${why}`);
  return why === null ? 0 : 1;
};

const MODES = { start, run };

/**
 * The program hold.js starts.
 * @param {string[]} argv `start` or `run`
 * @returns {Promise<number>} the mode's code, 64 for any other call
 */
const main = async (argv) => {
  if (argv.length !== 1 || !Object.hasOwn(MODES, argv[0])) {
    tell('usage: start|run');
    return USAGE_CODE;
  }
  return MODES[argv[0]]();
};

if (require.main === module) {
  // Set the code, never process.exit(): a keep-awake program still ending holds this one until it has.
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => { process.exitCode = errorStop(err); });
}
