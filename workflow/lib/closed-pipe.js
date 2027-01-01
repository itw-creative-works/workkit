/**
 * workflow/lib/closed-pipe.js: the quiet end of a program nobody reads any more, its pipe's reader gone (`| head`) or
 * its terminal closed, CJS, requiring nothing beyond Node: the one test of the error such a write gives, the end with
 * 141 in place of Node's report, and the ask whether the terminal still stands. Node preloads this file into every
 * program the command starts (nodeArgv in workkit/kit.js), which turns that end on there.
 * Usage: const { PIPE_CLOSED, isClosedPipe, endOnClosedPipe, askTerminals } = require('../lib/closed-pipe');
 */

const fs = require('fs');
const tty = require('tty');

// The code a shell gives a command whose reader went away (128 + SIGPIPE's 13).
const PIPE_CLOSED = 141;

// What Node answers a write into a closed pipe with; Windows answers either.
const CLOSED_CODES = ['EPIPE', 'EOF'];

// What a write to a terminal that went away answers, and a write to a failing disk too.
const GONE_CODE = 'EIO';

// The terminals this program began on, read at load: one that went away still answers as a terminal where its window's
// program alone ended, and no more once the shell in it did too.
const TERMINALS = [['stdout', 1], ['stderr', 2]].filter(([, fd]) => tty.isatty(fd));

/** Whether the terminal <fd> went away: a write of nothing shows nothing on one that stands, and fails on one that is gone. */
const isGone = (fd) => {
  try {
    fs.writeSync(fd, '');
    return false;
  } catch (err) {
    return err.code === GONE_CODE;
  }
};

// Each stream opened now, while its terminal stands: Node opens the terminal at a stream's first use, its own error
// report's included, and on one that is gone that waits for ever.
for (const [name, fd] of TERMINALS) if (!isGone(fd)) Reflect.get(process, name);

/**
 * Whether an error is a write's that nobody reads any more: into a pipe whose reader is gone, or to a terminal that
 * went away. No other call's with the same code (a `spawnSync` whose program closed its stdin), and no disk's EIO.
 * @param {*} err
 * @returns {boolean}
 */
const isClosedPipe = (err) => err?.syscall === 'write'
  && (CLOSED_CODES.includes(err.code) || (err.code === GONE_CODE && TERMINALS.some(([, fd]) => isGone(fd))));

/**
 * Ask each terminal this program began on whether it still stands, for a step that prints nothing before it starts a
 * program there: one started on a terminal that is gone may wait for ever.
 * @throws {Error} the write's own error for one that went away, which isClosedPipe knows
 */
const askTerminals = () => {
  for (const [, fd] of TERMINALS) fs.writeSync(fd, '');
};

/**
 * From here on a write no one caught that isClosedPipe knows ends this process quietly with PIPE_CLOSED, whether it
 * threw, was a stream's error event or a promise no one awaited. The monitor runs ahead of Node's own report, so any
 * other error keeps that whole, and a program that listens for its stdout's errors goes on as it means to.
 */
const endOnClosedPipe = () => {
  process.on('uncaughtExceptionMonitor', (err) => {
    if (isClosedPipe(err)) process.exit(PIPE_CLOSED);
  });
};

if (module.isPreloading) endOnClosedPipe();

module.exports = {
  PIPE_CLOSED, isClosedPipe, endOnClosedPipe, askTerminals,
};
