// workflow/lib/start-in-background.js: a Node program started in a session of its own, its output
// added to a log, and never waited for, CJS: the daily cleanup's run, the morning's job, the
// keep-awake manager, the kit repo's own update of the other repos.
// Usage: const { startInBackground } = require('./start-in-background');

const fs = require('fs');
const path = require('path');
const { spawn } = require('./run');
const { isFile } = require('./lock');

/**
 * Start `node <script> <args...>` detached and hidden, stdin closed, stdout and stderr added to
 * <log>, whose folder is made first.
 * @param {string} log the log's path
 * @param {string} script the program's path
 * @param {string[]} args its arguments
 * @param {{node?: string, env?: object, cwd?: string}} [options] the Node that runs it, its
 *   variables and its folder, each this process's own by default
 * @returns {Promise<string|null>} null once it has started, else why it could not
 * @throws {Error} at once, for a log that cannot be opened
 */
const startInBackground = (log, script, args, { node = process.execPath, env, cwd } = {}) => {
  fs.mkdirSync(path.dirname(log), { recursive: true });
  const fd = fs.openSync(log, 'a');
  return new Promise((resolve) => {
    if (!isFile(script)) {
      resolve('no such file');
      return;
    }
    const child = spawn(node, [script, ...args], {
      detached: true, windowsHide: true, stdio: ['ignore', fd, fd], env, cwd,
    });
    child.once('spawn', () => {
      child.unref();
      resolve(null);
    });
    child.once('error', (err) => resolve(err.message));
  }).finally(() => fs.closeSync(fd));
};

module.exports = { startInBackground };
