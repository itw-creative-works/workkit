/**
 * workflow/lib/body.js: a detached body's end, CJS: its last line is always
 * `<prefix>: exit <code>`, and a HUP, INT or TERM ends it with the code a
 * shell gives it, once its command has ended. Its traps (endTraps) serve a
 * run under a supervisor too (script-shell.js); a caller reads a run's answer
 * against that last line (unfinished).
 * Usage: const { bodyEnd, endTraps, unfinished } = require('./body');
 */

const fs = require('fs');
const { signalCode, END_SIGNALS } = require('./detach');
const { lastLines } = require('./attach');
const { readOrNull } = require('./read');
const { isClosedPipe } = require('./closed-pipe');
const { chomp } = require('../../hooks/mods/text.js');

/**
 * A shell's traps on HUP, INT and TERM: a signal ends nothing at once and
 * aborts `stop`, and `code()` answers the first signal's code (129, 130, 143).
 * @returns {{stop: AbortSignal, code: function(): (number|null)}} `code()` null before any signal
 */
const endTraps = () => {
  const stop = new AbortController();
  let signalled = null;
  for (const signal of END_SIGNALS) {
    process.on(signal, () => {
      if (signalled === null) signalled = signalCode(signal);
      stop.abort();
    });
  }
  return { stop: stop.signal, code: () => signalled };
};

/** A body's last line on stdout: a typed ship's reader or terminal may be gone, so then its code stands with nothing said. */
const sayLast = (line) => {
  try {
    fs.writeSync(1, line);
  } catch (err) {
    if (!isClosedPipe(err)) throw err;
  }
};

/**
 * Set a body's end. A signal ends nothing at once: the body ends as it would,
 * with the first signal's code (129, 130, 143), so it never ends before its
 * command. The body ends by its exit code, never process.exit(), so its own
 * output reaches stdout before the last line.
 * @param {string} prefix the last line's, `supervise`
 * @param {function} [cleanup] run before the last line
 * @returns {AbortSignal} aborted at the first signal, so a body starts no command after it
 */
const bodyEnd = (prefix, cleanup = () => {}) => {
  const traps = endTraps();
  process.on('exit', (code) => {
    if (traps.code() !== null) process.exitCode = traps.code();
    try {
      cleanup();
    } finally {
      sayLast(`${prefix}: exit ${process.exitCode ?? code}\n`);
    }
  });
  return traps.stop;
};

/**
 * Whether a run's answer is no answer: not interrupted, and a code other than 0
 * the command never recorded, or one <log>'s last line does not name as
 * `<prefix>: exit <code>`, the line a body that ended writes last.
 * @param {{rc: number, code: (number|null), int?: boolean}} done run's or runForeground's answer
 * @param {string} log the run's log
 * @param {string} prefix the body's, `ship`
 * @returns {boolean}
 */
const unfinished = (done, log, prefix) => {
  if (done.int || done.rc === 0) return false;
  const last = chomp(lastLines(Buffer.from(readOrNull(log) ?? ''), 1).toString());
  return done.code === null || last !== `${prefix}: exit ${done.rc}`;
};

module.exports = { bodyEnd, endTraps, unfinished };
