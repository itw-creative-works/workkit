// workflow/lib/pause.js: the one blocking wait the kit's Node shares, a poll
// loop's or a retry's (whole-write.js's `pause`), so it sleeps without a child process. Called from
// async code (whileHeld under attachRun, takeRunLock, saveLeft), it holds the event loop for its wait.
// Usage: const { pause } = require('../lib/pause');

const { pause } = require('./whole-write');

module.exports = { pause };
