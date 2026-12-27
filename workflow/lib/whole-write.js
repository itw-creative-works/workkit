/**
 * workflow/lib/whole-write.js: the write of a file a reader must never see
 * half-written, and what it stands on: the blocking wait, a file step tried
 * again while Windows holds the file, and a write's temp name. CJS, requiring
 * nothing beyond Node so workkit-core ships a copy (`whole-write.cjs`). The kit's
 * own code asks lib/{pause,held,temp,write}.js, each of which hands its part on.
 * Usage: const { writeWhole, whileHeld, tempOf, pause } = require('./whole-write');
 */

const fs = require('fs');

// The codes Windows answers for an instant on a file another process holds: EPERM or EACCES
// from a Node process copying, renaming or removing it, EBUSY from a program outside Node (an
// antivirus scan). How often a step is tried while it does, and how far apart: about two
// seconds, so a loaded runner's hold is ridden out.
const HELD_CODES = ['EPERM', 'EACCES', 'EBUSY'];
const HELD_TRIES = 100;
const HELD_WAIT_MS = 20;

// What a whole write's temp file puts between the file's name and the writing process's pid. Twin of
// hooks/mods/text.js's: a copy of workflow/ alone loads this file, so change both together.
const TEMP_INFIX = '.tmp.';

/**
 * Block the process for `ms` milliseconds.
 * @param {number} ms
 */
const pause = (ms) => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/**
 * `act()`'s answer, tried HELD_TRIES times HELD_WAIT_MS apart while Windows
 * answers one of HELD_CODES, so two processes on one file wait each other
 * out. It blocks while it waits (pause), inside async code too.
 * @param {function(): *} act a sync file step
 * @param {object} [opts]
 * @param {string} [opts.platform] the seam, process.platform by default
 * @param {function(): boolean} [opts.isHold] asked after such an answer, false where the caller sees that it says something else
 * @returns {*}
 * @throws {Error} any other error at once, every error off Windows at once, one that is no hold, and the last try's
 */
const whileHeld = (act, { platform = process.platform, isHold = () => true } = {}) => {
  for (let tried = 1; tried < HELD_TRIES; tried += 1) {
    try {
      return act();
    } catch (err) {
      if (platform !== 'win32' || !HELD_CODES.includes(err.code) || !isHold()) throw err;
    }
    pause(HELD_WAIT_MS);
  }
  return act();
};

/**
 * This process's temp file for a write of `file`.
 * @param {string} file
 * @returns {string} `<file>.tmp.<pid>`
 */
const tempOf = (file) => `${file}${TEMP_INFIX}${process.pid}`;

/**
 * Writes `text` to `file` through a temp file and a rename, so a reader never
 * sees it half-written; the rename rides out another process's hold (whileHeld).
 * A write or a rename that fails leaves no temp file behind.
 * @param {string} file
 * @param {string} text
 * @param {object} [opts]
 * @param {number} [opts.mode] the file's mode: it is created at it, never wider, and set to exactly it before the rename, so the umask cannot narrow it
 * @throws {Error} the failed write's, mode's or rename's own error
 */
const writeWhole = (file, text, { mode } = {}) => {
  const tmp = tempOf(file);
  try {
    // A temp file a killed write left goes first, so `wx` makes a new one, born at `mode`.
    fs.rmSync(tmp, { force: true });
    fs.writeFileSync(tmp, text, { mode, flag: 'wx' });
    // The mode is set on the temp file, so a chmod that fails leaves the target as it was.
    if (mode !== undefined) fs.chmodSync(tmp, mode);
    whileHeld(() => fs.renameSync(tmp, file));
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
};

module.exports = {
  pause, whileHeld, TEMP_INFIX, tempOf, writeWhole,
};
