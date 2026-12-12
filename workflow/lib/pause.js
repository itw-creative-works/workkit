// workflow/lib/pause.js: the one blocking wait the kit's Node shares, a poll
// loop's or a retry's, so it sleeps without a child process. Called from async
// code (whileHeld under attachRun, takeRunLock, saveLeft), it holds the event loop for its wait.
// Usage: const { pause } = require('../lib/pause');

/**
 * Block the process for `ms` milliseconds.
 * @param {number} ms
 */
const pause = (ms) => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

module.exports = { pause };
