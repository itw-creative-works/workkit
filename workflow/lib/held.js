/**
 * workflow/lib/held.js: a file step on a run's files tried again while Windows
 * holds the file for another process, CJS, requiring only lib/pause.js, so the
 * run modules below and above each other share it.
 * Usage: const { whileHeld } = require('./held');
 */

const { pause } = require('./pause');

// Windows answers EPERM for an instant on a file another process is copying,
// renaming or removing: how often a step is tried while it does, and how far apart.
const HELD_TRIES = 10;
const HELD_WAIT_S = 0.02;

/**
 * `act()`'s answer, tried HELD_TRIES times HELD_WAIT_S apart while Windows
 * answers EPERM, so two processes on one run's files wait each other out.
 * @param {function(): *} act a sync file step
 * @param {{platform?: string}} [seams] the platform, process.platform's by default
 * @returns {*}
 * @throws {Error} any other error at once, an EPERM off Windows at once, and the last try's
 */
const whileHeld = (act, { platform = process.platform } = {}) => {
  for (let tried = 1; tried < HELD_TRIES; tried += 1) {
    try {
      return act();
    } catch (err) {
      if (platform !== 'win32' || err.code !== 'EPERM') throw err;
    }
    pause(HELD_WAIT_S);
  }
  return act();
};

module.exports = { whileHeld };
