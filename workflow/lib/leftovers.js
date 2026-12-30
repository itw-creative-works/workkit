#!/usr/bin/env node
// workflow/lib/leftovers.js: the daily cleanup of what the kit left behind on
// this machine, in every repo at once: the snapshots, the proof
// runs, the temp folder, the roster repos' runs and temp files, the markers and
// locks, the day folders of a start's steps, old test times, and the branches killed
// cloud test runs left on the home repo. `start` runs it in the background once a
// day, one at a time, its lines in ~/.workkit/logs/leftovers.log, which a run that
// finished ends on `leftovers: exit <code>`.
// Usage: node leftovers.js start | run

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('./run');
const { sayAs } = require('./say');
const { today } = require('./day');
const { nativePath, errorStop } = require('./platform');
const { readOrNull, namesIn, entriesIn } = require('./read');
const { pidAlive } = require('./proc-state');
const { removeCopy } = require('./remove-copy');
const {
  takeLock, dropLock, lockNames, markPid, removeOld, sweepMarkers, MARKER_KEEP_DAYS,
} = require('./lock');
const { dayOld, sweepLocks } = require('./run-lock');
const { runPaths } = require('./run-paths');
const { clearLeftSlots } = require('./saved-runs');
const { leftTempsIn } = require('./temp');
const { tempOwner } = require('./owned-temp');
const { home } = require('./records');
const { rosterRoots, ROSTER_UNPARSED } = require('./settings');
const { sweepRuns } = require('./proof-dir');
const { sweepSnapshots } = require('./snapshot');
const { sweepBranches } = require('../cloud/parcel');
const { cacheDirOf } = require('../../hooks/mods/log.js');
const { shellEnvOf } = require('../../hooks/mods/markers.js');
const { STATE_DIR } = require('../../hooks/mods/settings.js');
const { healDayDir } = require('../../hooks/mods/standards.js');
const { inboxCacheDir, lookDir } = require('../../hooks/mods/state-check.js');

const USAGE_CODE = 64;
const NAME = 'leftovers';
const EXIT = new RegExp(`^${NAME}: exit (\\d+)$`);

// A seed folder of a workkit-core older than ownedTemp, which names no process: no test run lives a day.
const OLD_SEED = /^workkit-seed-[A-Za-z0-9]{6}$/;

// The command's own lines, which the workflow:standards hook hands on as they are.
const tell = sayAs(NAME);

const shellEnv = () => shellEnvOf(process.env, process.platform);

const logFile = () => `${home()}/logs/${NAME}.log`;
// The day an unfinished or failed run was last told of, so a machine of many repos hears it once.
const toldFile = () => `${home()}/logs/${NAME}.told`;
const lockDir = () => `${cacheDirOf(shellEnv())}/${NAME}.lock`;

/**
 * The log's line for a file or folder this file's steps removed.
 * @param {string} at its path, printed as nativePath spells it
 * @param {string} why what made it a leftover
 * @param {string} [platform] the platform the spelling is for, nativePath's seam
 * @returns {string}
 */
const removedLine = (at, why, platform) => `removed ${nativePath(at, { platform })} (${why})`;

/** `at` removed whole, every link in it unlinked first (removeCopy), and said; one that will not go waits for another day. */
const clear = (at, why, say) => {
  try {
    removeCopy(at);
    say(removedLine(at, why));
  } catch (err) {
    say(`could not remove ${nativePath(at)}: ${err.message}`);
  }
};

/** Whether <at> is an old seed (OLD_SEED): a real folder at mkdtemp's mode, 0700, which one a person made is not. */
const isSeed = (at) => {
  if (!OLD_SEED.test(path.basename(at))) return false;
  const stat = fs.lstatSync(at, { throwIfNoEntry: false });
  return stat?.isDirectory() === true && (stat.mode & 0o7777) === 0o700;
};

/** Each folder and file in the temp folder over a day old whose owner's process is gone (tempOwner), an old seed folder among them. */
const sweepTemp = (say) => {
  for (const name of namesIn(os.tmpdir())) {
    const owner = tempOwner(name);
    const at = path.join(os.tmpdir(), name);
    if (owner === null && !isSeed(at)) continue;
    if (dayOld(at) && !pidAlive(owner, spawnSync)) clear(at, 'its process is gone', say);
  }
};

/** Each temp file a killed write left in `dir` (leftTempsIn). */
const sweepWrites = (dir, say) => {
  for (const temp of leftTempsIn(dir)) clear(temp, 'its write was cut off', say);
};

/** The killed writes' temp files in the machine folder, the two that hold a secret among them. */
const sweepMachine = (say) => {
  for (const dir of [home(), `${home()}/logs`, `${home()}/identity`, `${home()}/cloud`]) sweepWrites(dir, say);
};

/** Each roster repo's test runs and temp files. */
const sweepRepos = async (say) => {
  const roots = rosterRoots();
  if (roots === null) throw new Error(ROSTER_UNPARSED);
  for (const root of roots) {
    try {
      for (const log of await clearLeftSlots(root, say)) say(removedLine(log, 'its test run is gone'));
      const state = `${root}/${STATE_DIR}`;
      const works = entriesIn(state).filter((entry) => entry.isDirectory()).map((entry) => `${state}/${entry.name}`);
      for (const dir of [path.dirname((await runPaths(root, 'suite')).log), state, ...works]) sweepWrites(dir, say);
    } catch (err) {
      say(`could not sweep ${root}: ${err.message}`);
    }
  }
};

const oldFor = (days) => `not written for ${days} days`;

/** Each file in `dir` last written over that many days ago (removeOld). */
const sweepOld = (dir, days, say) => {
  for (const file of removeOld(dir, days)) say(removedLine(file, oldFor(days)));
};

/** The old marker files, and the lock folders nobody holds. */
const sweepMarks = async (say) => {
  for (const file of sweepMarkers(home())) say(removedLine(file, oldFor(MARKER_KEEP_DAYS)));
  for (const lock of await sweepLocks(home())) say(removedLine(lock, 'its run is gone'));
};

/** The folders a start's steps keep of one small file per repo: the heal's days, the inbox counts and the format look's marks. */
const sweepDays = (say) => {
  for (const dirIn of [healDayDir, inboxCacheDir, lookDir]) sweepOld(dirIn(shellEnv()), MARKER_KEEP_DAYS, say);
};

// The times of a package tested again within a month still order its next run.
const TIMES_KEEP_DAYS = 30;

/** The old test times, one file per package: each folder a test makes and runs the runner in leaves one too. */
const sweepTimes = (say) => sweepOld(`${cacheDirOf(shellEnv())}/test-times`, TIMES_KEEP_DAYS, say);

// Each step, in order, with the words its failure names it by.
const STEPS = [
  ['the snapshots', sweepSnapshots],
  ['the proof runs', (say) => sweepRuns(Date.now(), say)],
  ['the temp folder', sweepTemp],
  ['the machine folder', sweepMachine],
  ['the repos', sweepRepos],
  ['the markers', sweepMarks],
  ['the day folders', sweepDays],
  ['the test times', sweepTimes],
  // The last, since it alone asks the network.
  ['the branches of cloud test runs', (say) => sweepBranches(Date.now(), say)],
];

/** Whether a run is going: its lock names a process still running, one still taking it included. */
const going = () => lockNames(lockDir()).some((name) => pidAlive(markPid(name), spawnSync));

/** The last run as its log tells it: null with no line of one, `code` null for a run that never finished, `at` its last write in ms. */
const lastRun = () => {
  const text = readOrNull(logFile())?.trimEnd();
  if (!text) return null;
  const code = EXIT.exec(text.split('\n').pop())?.[1];
  return { code: code === undefined ? null : Number(code), at: fs.statSync(logFile()).mtimeMs };
};

/**
 * One cleanup, its lines written over the last one's log. A step that throws is
 * one line, and the next still runs. With another run going, or one that
 * finished while this one waited for the lock, it does nothing. The whole wait,
 * since only its last try clears a lock a killed run left half made (takeLock).
 * @returns {Promise<number>} 0, or 1 when a step threw
 */
const run = async () => {
  if (going()) return 0;
  const asked = Date.now();
  const lock = lockDir();
  if (!(await takeLock(lock))) return 0;
  try {
    const last = lastRun();
    if (last !== null && last.code !== null && last.at >= asked) return 0;
    fs.mkdirSync(path.dirname(logFile()), { recursive: true });
    fs.writeFileSync(logFile(), '');
    const say = (text) => fs.appendFileSync(logFile(), `${NAME}: ${text}\n`);
    let code = 0;
    for (const [what, step] of STEPS) {
      try {
        await step(say);
      } catch (err) {
        code = 1;
        say(`could not sweep ${what}: ${err.message}`);
      }
    }
    say(`exit ${code}`);
    return code;
  } finally {
    dropLock(lock);
  }
};

/** The line for a run that never finished or one that failed, once a day for the machine. */
const tellLast = ({ code }) => {
  if (code === 0 || readOrNull(toldFile()) === today()) return;
  tell(`the last cleanup ${code === null ? 'did not finish' : 'failed'}; its log is ${nativePath(logFile())}`);
  fs.writeFileSync(toldFile(), today());
};

/**
 * The day's run started in the background, never waited for; nothing while one
 * runs or once one finished clean today.
 * @returns {Promise<number>} 0, or 1 when it could not start
 */
const start = async () => {
  if (going()) return 0;
  const last = lastRun();
  if (last?.code === 0 && today(new Date(last.at)) === today()) return 0;
  if (last !== null) tellLast(last);
  fs.mkdirSync(path.dirname(logFile()), { recursive: true });
  // The log for what the run cannot write itself: a stack before its first line, or its last.
  const fd = fs.openSync(logFile(), 'a');
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [__filename, 'run'], {
      detached: true, windowsHide: true, stdio: ['ignore', fd, fd],
    });
    child.once('error', (err) => {
      tell(`the cleanup could not start: ${err.message}`);
      resolve(1);
    });
    child.once('spawn', () => {
      child.unref();
      resolve(0);
    });
  }).finally(() => fs.closeSync(fd));
};

const MODES = { start, run };

/**
 * The command the workflow:standards hook runs.
 * @param {string[]} argv `start` or `run`
 * @returns {Promise<number>} the mode's code, 64 for any other call
 */
const main = async ([mode]) => {
  if (!Object.hasOwn(MODES, mode ?? '')) {
    tell('usage: start|run');
    return USAGE_CODE;
  }
  return MODES[mode]();
};

if (require.main === module) {
  // Set the code, never process.exit(): exiting discards output still buffered for a pipe.
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => { process.exitCode = errorStop(err); });
}

module.exports = { start, run, removedLine };
