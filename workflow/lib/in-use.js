/**
 * workflow/lib/in-use.js: who uses a snapshot, its copy or a proof run folder,
 * CJS: each user's empty file `used.<pid>` in the folder, which counts while
 * that process runs, so a removal leaves the folder alone.
 * Usage: const { markUse, inUse } = require('./in-use');
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('./run');
const { pidAlive } = require('./proc-state');

const USE = /^used\.(\d+)$/;

/**
 * Mark the folder <dir> used by the process <pid>.
 * @param {string} dir
 * @param {number} [pid] this process by default
 * @returns {function(): void} ends the use; a second call, or one after the folder went, does nothing
 * @throws {Error} the mark's write error
 */
const markUse = (dir, pid = process.pid) => {
  const file = path.join(dir, `used.${pid}`);
  fs.writeFileSync(file, '');
  return () => fs.rmSync(file, { force: true });
};

/**
 * Whether a process named by a mark in <dir> still runs (pidAlive); a folder
 * that cannot be read counts as in use.
 * @param {string} dir
 * @returns {boolean}
 */
const inUse = (dir) => {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return true;
  }
  return names.some((name) => pidAlive(USE.exec(name)?.[1], spawnSync));
};

module.exports = { markUse, inUse };
