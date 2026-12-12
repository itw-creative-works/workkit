/**
 * workflow/lib/held.js: a file step on a run's files tried again while Windows
 * holds the file for another process, and a file removed that way, CJS, requiring
 * only lib/pause.js, so the run modules below and above each other share it.
 * Usage: const { whileHeld, removeHeld } = require('./held');
 */

const fs = require('fs');
const { pause } = require('./pause');

// The codes Windows answers for an instant on a file another process holds: EPERM
// from a Node process copying, renaming or removing it, EBUSY from a program
// outside Node (an antivirus scan). How often a step is tried while it does, and
// how far apart: about two seconds, so a loaded runner's hold is ridden out.
const HELD_CODES = ['EPERM', 'EBUSY'];
const HELD_TRIES = 100;
const HELD_WAIT_MS = 20;

/**
 * `act()`'s answer, tried HELD_TRIES times HELD_WAIT_MS apart while Windows
 * answers one of HELD_CODES, so two processes on one run's files wait each other
 * out. It blocks while it waits (pause), inside async code too.
 * @param {function(): *} act a sync file step
 * @param {{platform?: string}} [seams] the platform, process.platform's by default
 * @returns {*}
 * @throws {Error} any other error at once, every error off Windows at once, and the last try's
 */
const whileHeld = (act, { platform = process.platform } = {}) => {
  for (let tried = 1; tried < HELD_TRIES; tried += 1) {
    try {
      return act();
    } catch (err) {
      if (platform !== 'win32' || !HELD_CODES.includes(err.code)) throw err;
    }
    pause(HELD_WAIT_MS);
  }
  return act();
};

/**
 * <file> removed, none there is no error, riding out another process's hold (whileHeld);
 * with <when>, only on a try that finds it true, so a hold that outlasts the check sees it again.
 * @param {string} file
 * @param {{when?: function(): boolean, platform?: string}} [opts] the guard, every try's; the platform, whileHeld's seam
 */
const removeHeld = (file, { when = () => true, platform } = {}) => whileHeld(() => {
  if (when()) fs.rmSync(file, { force: true });
}, { platform });

module.exports = { whileHeld, removeHeld };
