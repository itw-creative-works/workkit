/**
 * workflow/lib/detach.js: the detached runner, a command that outlives the
 * shell that started it. Two stages: the launcher truncates the log, starts a
 * supervisor copy of itself in its own session, prints its pid and exits; the supervisor runs
 * the command into the log, WORKKIT_SUPERVISED=1 set on it, and writes its exit
 * code to the done file, holding the computer awake meanwhile (awake/hold.js). With a
 * root it reads the run every tests.check minutes (lib/pulse.js); an `end` file
 * beside the done file ends the run.
 * Usage: node detach.js <log> <done> [--root <root>] [--what <words>] -- <cmd> [args...]   (lib/runs.js runs it)
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('./run');
const { judge, FROZEN_CHECKS, LOOK_CHECKS, WORK_FLOOR, FROZEN_CODE } = require('./pulse');
const { treeOf, endTreeOf } = require('./tree');
const { writeWhole } = require('./write');
const { removeHeld } = require('./held');

const SUPERVISE = '--supervise';
const ROOT = '--root';
const CHECK = '--check';
const WHAT = '--what';
const USAGE = 'usage: detach.js <log> <done> [--root <root>] [--what <words>] -- <cmd> [args...]';

// Set to 1 on the command a supervisor runs.
const SUPERVISED = 'WORKKIT_SUPERVISED';

// How often the supervisor looks for an `end` file beside the done file.
const END_POLL_MS = 1000;

// The longest gap between two reads of the run's processes, and the fewest
// reads in one check: a short-lived child is caught while it runs.
const SAMPLE_MS = 5000;
const MIN_SAMPLES = 4;

/**
 * The code a shell gives a command that ended on <signal>.
 * @param {string} signal a signal's name, `SIGTERM`
 * @returns {number}
 * @throws {Error} a name the platform does not know
 */
const signalCode = (signal) => {
  const number = os.constants.signals[signal];
  if (!Number.isInteger(number)) throw new Error(`detach: no signal is named ${signal}`);
  return 128 + number;
};

/**
 * A child's end as a shell's code: its exit code, else its signal's (signalCode).
 * @param {number|null} code the `close` or `exit` event's code
 * @param {string|null} signal the event's signal
 * @returns {number}
 */
const exitOf = (code, signal) => (code === null ? signalCode(signal) : code);

// The code a shell gives a command that never started.
const startFailed = 127;

// The code a shell gives a command it found and cannot run.
const notRunnable = 126;

/**
 * A spawnSync result's end as a shell's code: startFailed when it never
 * started (no code and no signal), else exitOf.
 * @param {{status: number|null, signal: string|null}} res
 * @returns {number}
 */
const codeOf = (res) => (res.status === null && !res.signal ? startFailed : exitOf(res.status, res.signal));

/**
 * Whether <env> is a supervised run's: the mark a supervisor sets on its command.
 * @param {object} env an environment, `process.env`
 * @returns {boolean}
 */
const isSupervised = (env) => env[SUPERVISED] === '1';

// The code a requested end records: the one a shell gives a terminated command.
const ENDED_CODE = signalCode('SIGTERM');

// The signals that end a run's caller, and the code of an interrupted call.
const END_SIGNALS = ['SIGHUP', 'SIGINT', 'SIGTERM'];
const INT_CODE = signalCode('SIGINT');

/**
 * The argument list, or null when it is not
 * `<log> <done> [<flag> <value>] [--what <words>] -- <cmd> [args...]`.
 * @param {string[]} argv
 * @param {string} flag the stage's own optional flag, `--root` or `--check`
 * @returns {{log: string, done: string, value: (string|null), what: (string|null), cmd: string, args: string[]}|null}
 */
const parse = (argv, flag) => {
  const [log, done, ...rest] = argv;
  // The next flag's value taken off the list: null when the flag is not there, '' for one with no value.
  const taken = (name) => (rest[0] === name ? rest.splice(0, 2)[1] || '' : null);
  const value = taken(flag);
  const what = taken(WHAT);
  const [sep, cmd, ...args] = rest;
  if (!log || !done || value === '' || what === '' || sep !== '--' || !cmd) return null;
  return { log, done, value, what, cmd, args };
};

/**
 * The launcher: with a root, reads its tests.check first, a bad value exit 2
 * with nothing run; then truncates the log, drops a stale done file, starts
 * the supervisor detached (a new session on POSIX, the parent's death changes
 * nothing) and prints its pid. A supervisor that cannot start says so, and 1.
 * @param {string[]} argv
 * @returns {number} the exit code
 */
const launch = (argv) => {
  const job = parse(argv, ROOT);
  if (!job) {
    console.error(USAGE);
    return 2;
  }
  let check = [];
  if (job.value !== null) {
    // Loaded only with a root: a run without one needs nothing outside workflow/lib.
    const { settingsAt } = require('./settings');
    const { checkMinutes } = require('../../hooks/mods/settings.js');
    const settings = settingsAt(job.value);
    try {
      check = [CHECK, String(checkMinutes(settings))];
    } catch (err) {
      console.error(`detach: ${err.message}`);
      return 2;
    }
  }
  fs.writeFileSync(job.log, '');
  removeHeld(job.done);
  const what = job.what === null ? [] : [WHAT, job.what];
  const supervisor = spawn(process.execPath, [__filename, SUPERVISE, job.log, job.done, ...check, ...what, '--', job.cmd, ...job.args], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  supervisor.on('error', (err) => console.error(`detach: ${err.message}`));
  supervisor.unref();
  if (supervisor.pid === undefined) return 1;
  process.stdout.write(`${supervisor.pid}\n`);
  return 0;
};

/** A span of checks in minutes, rounded clear of float noise. */
const minutesOf = (minutes, checks) => Math.round(minutes * checks * 1e6) / 1e6;

/** One evidence line per process: its pid, the processor seconds it used in the last check, its command. */
const evidenceOf = (gains) => gains.map(({ pid, gain, command }) => `detach:   ${pid} ${gain.toFixed(2)}s ${command}\n`).join('');

/**
 * The reads in one check of `checkMs` and the gap between them: one at least
 * every SAMPLE_MS, and never fewer than MIN_SAMPLES.
 * @param {number} checkMs
 * @returns {{samples: number, every: number}}
 */
const samplingOf = (checkMs) => {
  const samples = Math.max(MIN_SAMPLES, Math.ceil(checkMs / SAMPLE_MS));
  return { samples, every: checkMs / samples };
};

/**
 * The supervisor's reads of the tree under `pid`: `start` takes the first,
 * then `sample` reads it again and, at every `samples`th read, judges the
 * check and hands each verdict but alive to `on` with the evidence. Output is
 * the log's growth; work is the processor seconds gained across the check's
 * reads reaching the floor, or a process new since the read before. A read
 * that throws calls `on.fail` with the error; a tree that cannot be read
 * (Windows) calls `on.off`.
 * @param {{out: number, pid: number, minutes: number, samples: number}} run the log's handle, the command's pid, the check's length, the reads in one check
 * @param {{frozen: function, look: function, off: function, fail: function}} on
 * @returns {{start: function, sample: function}}
 */
const pulseOf = ({ out, pid, minutes, samples }, on) => {
  let state;
  let size = 0;
  let taken = 0;
  let born = false;
  let used = new Map();
  let gained = new Map();
  // The tree, or null when it cannot be read; a throw is on.fail's.
  const read = () => {
    try {
      const tree = treeOf(pid);
      if (tree === null) on.off();
      return tree;
    } catch (err) {
      on.fail(err);
      return null;
    }
  };
  const start = () => {
    const tree = read();
    if (tree !== null) used = new Map(tree.map((proc) => [proc.pid, proc.cpu]));
  };
  const sample = () => {
    const tree = read();
    if (tree === null) return;
    for (const proc of tree) {
      const before = used.get(proc.pid);
      if (before === undefined) born = true;
      const gain = (gained.get(proc.pid)?.gain ?? 0) + Math.max(0, proc.cpu - (before ?? 0));
      gained.set(proc.pid, { pid: proc.pid, command: proc.command, gain });
    }
    used = new Map(tree.map((proc) => [proc.pid, proc.cpu]));
    taken += 1;
    if (taken < samples) return;
    const now = fs.fstatSync(out).size;
    const gains = [...gained.values()];
    const work = born || gains.reduce((sum, { gain }) => sum + gain, 0) >= WORK_FLOOR * minutes * 60;
    const judged = judge(state, { output: now !== size, work });
    state = judged.state;
    size = now;
    taken = 0;
    born = false;
    gained = new Map();
    if (judged.verdict !== 'alive') on[judged.verdict](evidenceOf(gains));
  };
  return { start, sample };
};

/**
 * Asks for the computer to stay awake until let go (keepHeld, awake/hold.js), loaded only
 * here, since the cloud brief's copy of this file starts no run and has no awake/ beside it.
 * Nothing an ask does reaches the run: one not held, or that throws, is one line through <say>.
 * @param {string|null} what the hold's words, null for a supervised run named by this process's folder
 * @param {function(string): void} say writes one line to the log, or to a typed ship's stderr (runForeground, lib/attach.js)
 * @returns {function(): void} lets go, once the ask has its answer
 */
const keepAwake = (what, say) => {
  const ask = async () => {
    const { keepHeld } = require('../awake/hold');
    return keepHeld({ what: what ?? require('./run-paths').whatOf(process.cwd(), 'run') });
  };
  const asked = ask().catch((err) => ({ why: err.message.split('\n')[0], letGo: () => {} }));
  asked.then(({ why }) => {
    if (why !== null) say(`detach: the computer may sleep during the run (${why})`);
  }).catch(() => { /* a log that takes no line, on a full disk, loses the line and not the run */ });
  return () => {
    asked.then(({ letGo }) => letGo());
  };
};

/**
 * The supervisor: runs the command with stdout and stderr written to the log,
 * then records its exit code. A command killed by a signal records 128 plus
 * the signal's number, the way a shell reports it. With a check it ends a
 * frozen run (FROZEN_CODE) and writes a look for an unclear one; an `end` file
 * ends the run (ENDED_CODE). An end writes an `ending` file beside the done
 * file first. An ended run records its own code, never the command's, once its
 * whole tree is gone; an end that fails with the command alive records nothing,
 * removes `end` and `ending`, and the run goes on. The computer is held awake (keepAwake) until the code is recorded.
 * @param {string[]} argv
 * @returns {number|undefined} a usage code, or nothing while the command runs
 */
const supervise = (argv) => {
  const job = parse(argv, CHECK);
  if (!job) {
    console.error(USAGE);
    return 2;
  }
  // Opened for writing, never 'a': a Git Bash child cannot write to the
  // append-only handle Node makes on Windows, and its output would be lost.
  // The supervisor's own lines go through it too, at the command's offset.
  const out = fs.openSync(job.log, 'w');
  const say = (line) => fs.writeSync(out, `${line}\n`);
  const beside = (name) => path.join(path.dirname(job.done), name);
  const timers = [];
  let finished = false;
  let ending = false;
  // The mark a `test` event reads (script-shell.js): already supervised, it runs
  // in the foreground and is never detached again.
  const env = { ...process.env, [SUPERVISED]: '1' };
  const child = spawn(job.cmd, job.args, { stdio: ['ignore', out, out], env, windowsHide: true });
  // Asked once the command runs, so no command waits for an ask to start.
  const letSleep = keepAwake(job.what, say);
  const finish = (code) => {
    if (finished) return;
    finished = true;
    timers.forEach(clearInterval);
    writeWhole(job.done, `${code}\n`);
    letSleep();
  };
  child.on('error', (err) => {
    say(`detach: ${job.cmd}: ${err.message}`);
    finish(startFailed);
  });
  child.on('exit', (code, signal) => {
    if (!ending) finish(exitOf(code, signal));
  });
  // The timers run on through an end, so a failed one leaves the end poll and
  // the checks as they were; finish() clears them. The `ending` file answers an
  // end request: the caller waits on while it stands and this supervisor lives.
  const end = (code, line) => {
    if (ending || finished) return;
    ending = true;
    fs.writeFileSync(beside('ending'), '');
    endTreeOf(child.pid)
      .catch((err) => {
        if (child.exitCode === null && child.signalCode === null) throw err;
        say(`detach: ${err.message}`);
      })
      .then(() => {
        say(line);
        finish(code);
      }, (err) => {
        say(`detach: the run could not be ended (${err.message}), so it goes on`);
        removeHeld(beside('end'));
        removeHeld(beside('ending'));
        ending = false;
      });
  };
  timers.push(setInterval(() => {
    if (fs.existsSync(beside('end'))) end(ENDED_CODE, `detach: the run was ended on request (exit ${ENDED_CODE})`);
  }, END_POLL_MS));
  if (job.value === null || child.pid === undefined) return undefined;
  const minutes = Number(job.value);
  const { samples, every } = samplingOf(minutes * 60000);
  // The timer's first call comes `every` ms on, after pulse is set below.
  const check = setInterval(() => {
    if (!ending) pulse.sample();
  }, every);
  timers.push(check);
  const pulse = pulseOf({ out, pid: child.pid, minutes, samples }, {
    frozen: (evidence) => {
      fs.writeSync(out, evidence);
      end(FROZEN_CODE, `detach: no output and no processor use for ${minutesOf(minutes, FROZEN_CHECKS)} minutes, so the run was ended (exit ${FROZEN_CODE})`);
    },
    look: (evidence) => {
      writeWhole(beside('look'), `detach: no output for ${minutesOf(minutes, LOOK_CHECKS)} minutes, but the run still uses the processor:\n${evidence}`);
    },
    off: () => clearInterval(check),
    fail: (err) => {
      clearInterval(check);
      say(`detach: could not read the run's processes (${err.message}), so the checks are off`);
    },
  });
  pulse.start();
  return undefined;
};

// Ahead of the run: what the supervisor loads for its ask requires this file in turn.
module.exports = {
  signalCode, exitOf, startFailed, notRunnable, codeOf, isSupervised, END_SIGNALS, INT_CODE, keepAwake,
};

if (require.main === module) {
  const argv = process.argv.slice(2);
  const code = argv[0] === SUPERVISE ? supervise(argv.slice(1)) : launch(argv);
  if (code !== undefined) process.exitCode = code;
}
