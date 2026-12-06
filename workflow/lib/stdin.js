/**
 * workflow/lib/stdin.js: a verb's stdin both ways, CJS: the one read of its own
 * (the whole of it as text, or undefined at a terminal, which holds no body of
 * the caller's own; each verb keeps its own line for a missing body), and the
 * hand-over of a body that may pass a pipe's size to a child as its stdin.
 * Usage: const { stdinText, withStdinFile } = require('../lib/stdin');
 */

const fs = require('fs');
const path = require('path');
const tty = require('tty');
const { withScratch } = require('./scratch');

/**
 * Stdin read whole, read from fd 0, never `process.stdin`: touching it makes a
 * piped fd 0 non-blocking, so a slow pipe's read throws EAGAIN.
 * @returns {string|undefined} undefined when fd 0 is a terminal
 */
const stdinText = () => (tty.isatty(0) ? undefined : fs.readFileSync(0, 'utf8'));

/**
 * spawnSync's answer for a child never started: its stdin's scratch file could
 * not be made, written or opened, the system's reason (EACCES, ENOSPC) named.
 * @param {Error} err the file system's error
 * @returns {{error: Error, status: null, signal: null}}
 * @throws {Error} <err> itself when it is no system call's: a bug, never a full disk
 */
const notStarted = (err) => {
  if (!err.syscall) throw err;
  return { error: new Error(`no scratch file for its stdin (${err.code})`), status: null, signal: null };
};

/**
 * A synchronous child start handed <text>, a body that may pass what a pipe
 * holds, as its stdin: <run> gets the fd of a scratch file holding it, for the
 * child's stdio slot 0, so no `input` pipe has to be fed while the child reads,
 * a feed that can stall. The file is closed and removed however <run> ended.
 * @param {string} text the child's whole stdin
 * @param {(fd: number) => object} run starts the child, answering spawnSync's answer
 * @returns {object} what <run> answered; a scratch file that failed, a start that failed (notStarted)
 */
const withStdinFile = (text, run) => withScratch((scratch) => {
  const file = path.join(scratch, 'stdin');
  let fd;
  try {
    fs.writeFileSync(file, text);
    fd = fs.openSync(file, 'r');
  } catch (err) {
    return notStarted(err);
  }
  try {
    return run(fd);
  } finally {
    fs.closeSync(fd);
  }
}, 'workkit-stdin.', notStarted);

module.exports = { stdinText, withStdinFile };
