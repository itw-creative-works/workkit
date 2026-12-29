/**
 * workflow/lib/bounded.js: one program run to its end under a bound, stdin
 * closed, both streams read: past the bound its whole tree is ended and it
 * answers 124, as `timeout` exits. The jobs' children and the command's
 * reads that must answer in time (a captive portal never does) share it, and
 * the one rule every millisecond variable is read by.
 * Usage: const { bounded, msOf, ghTimeout } = require('../lib/bounded');
 */

const { inspect } = require('node:util');
const { spawn } = require('./run');
const { exitOf, startFailed } = require('./detach');
const { endTreeOf } = require('./tree');
const { REFUSED_MS } = require('./platform');

// The code a run past its bound answers, as `timeout` exits.
const TIMED_OUT = 124;

// The most ms a timeout may hold: node's timers hold 2^31 - 1 at most.
const MAX_TIMEOUT = 2147483647;

// Decimal digits with a `_` between two groups and no leading zero, so `010` and `0_10` are refused.
// workkit-core's suite-timeout.js holds the same rule: that package cannot require this file.
const WHOLE_TEXT = /^[1-9]\d*(?:_\d+)*$/;

// ghTimeout's own default, for the commands' reads and the morning's marker.
const GH_TIMEOUT = 10000;

/**
 * A millisecond variable's value: <fallback> when <name> is unset, else its
 * digits, `_` allowed between two groups, more than 0 and at most MAX_TIMEOUT.
 * @param {object} env the variables
 * @param {string} name the variable's name
 * @param {number} fallback the ms when it is unset
 * @returns {number}
 * @throws {Error} `<name> must be a positive whole number of milliseconds, got <value>`, an empty value as '',
 *   its code REFUSED_MS
 */
const msOf = (env, name, fallback) => {
  const value = env[name];
  if (value === undefined) return fallback;
  const ms = WHOLE_TEXT.test(value) ? Number(value.replaceAll('_', '')) : 0;
  if (ms > 0 && ms <= MAX_TIMEOUT) return ms;
  throw Object.assign(new Error(`${name} must be a positive whole number of milliseconds, got ${value === '' ? inspect(value) : value}`), { code: REFUSED_MS });
};

/**
 * The bound of a gh run, asked wherever a Node program of the kit starts gh under one.
 * @param {object} env the variables
 * @param {number} [fallback] the caller's own bound when none is set, GH_TIMEOUT by default
 * @returns {number} WORKKIT_GH_TIMEOUT's ms, else <fallback>
 * @throws {Error} msOf's line for a value outside the rule
 */
const ghTimeout = (env, fallback = GH_TIMEOUT) => msOf(env, 'WORKKIT_GH_TIMEOUT', fallback);

/** bounded's run, once its bound is checked: spawn's options, stdio among them. */
const runBound = (command, args, bound, { stdio, ...options }) => new Promise((resolve) => {
  const chunks = [];
  const outChunks = [];
  const errChunks = [];
  let timedOut = false;
  let done = false;
  const child = spawn(command, args, { windowsHide: true, ...options, stdio });
  const finish = (status) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    // A grandchild that outlived the end may hold a pipe: the answer waits on no one.
    child.stdout?.destroy();
    child.stderr?.destroy();
    resolve({
      status: timedOut ? TIMED_OUT : status,
      output: Buffer.concat(chunks).toString('utf8'),
      stdout: Buffer.concat(outChunks).toString('utf8'),
      stderr: Buffer.concat(errChunks).toString('utf8'),
      timedOut,
    });
  };
  // A tree that cannot be read or ended still loses its head, and the output says why.
  const timer = setTimeout(() => {
    timedOut = true;
    endTreeOf(child.pid)
      .catch((err) => {
        chunks.push(Buffer.from(`${err.message}\n`));
        child.kill('SIGKILL');
      })
      .then(() => finish(TIMED_OUT));
  }, bound);
  child.stdout?.on('data', (chunk) => {
    chunks.push(chunk);
    outChunks.push(chunk);
  });
  child.stderr?.on('data', (chunk) => {
    chunks.push(chunk);
    errChunks.push(chunk);
  });
  child.on('error', (err) => {
    const line = Buffer.from(`${command}: ${err.message}\n`);
    chunks.push(line);
    errChunks.push(line);
    finish(startFailed);
  });
  child.on('close', (code, signal) => finish(exitOf(code, signal)));
});

/**
 * Runs one child to its end. Past the bound its whole tree is ended and it
 * answers 124, as a hang is a failure with no code of its own. A failed start
 * answers startFailed with `<command>: <message>` in `output` and `stderr`.
 * @param {string} command
 * @param {string[]} args
 * @param {object} options spawn's, plus `bound`: the bound in ms;
 *   `stdio` is spawn's, stdin closed and both streams read by default
 * @returns {Promise<{status: number, output: string, stdout: string, stderr: string, timedOut: boolean}>}
 *   output: stdout and stderr in the order they came, and the bound's own line; stdout and stderr: each alone
 * @throws {TypeError} a bound that is not a positive number, before anything starts
 */
const bounded = (command, args, { bound, stdio = ['ignore', 'pipe', 'pipe'], ...options }) => {
  if (!Number.isFinite(bound) || bound <= 0) throw new TypeError(`bounded: bound must be a positive number of milliseconds, got ${String(bound)}`);
  return runBound(command, args, bound, { ...options, stdio });
};

module.exports = { bounded, msOf, ghTimeout };
