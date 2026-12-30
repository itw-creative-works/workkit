/**
 * workflow/lib/run-times.js: how long each package's last whole green test run took, all its script does and its parts in
 * cloud sessions included, CJS: one file in the kit's cache folder, a package's folder to its milliseconds. By it a run is
 * known to be a long one where its script starts the packages' tests itself (cloud/where.js).
 * Usage: const { runTimeOf, keepRunTime } = require('./lib/run-times');
 */

const fs = require('fs');
const path = require('path');
const { readJsonOrNull } = require('./read');
const { writeWhole } = require('./write');
const { cacheDirOf } = require('../../hooks/mods/log.js');
const { shellEnvOf } = require('../../hooks/mods/markers.js');

const timesFile = () => path.join(cacheDirOf(shellEnvOf(process.env, process.platform)), 'run-times.json');

const heldIn = (file) => Object.fromEntries(Object.entries(readJsonOrNull(file) ?? {}).filter(([, ms]) => Number.isFinite(ms)));

/**
 * The milliseconds of a package's last whole green run.
 * @param {string} dir the package's folder, absolute
 * @returns {number|null} null where none is known
 */
const runTimeOf = (dir) => heldIn(timesFile())[dir] ?? null;

/**
 * Keeps the time of such a run. A folder that is gone loses its own; a time that cannot be written costs the next run a guess.
 * @param {string} dir the package's folder, absolute
 * @param {number|null} ms null takes an older one away
 * @returns {void}
 */
const keepRunTime = (dir, ms) => {
  const file = timesFile();
  const kept = Object.entries({ ...heldIn(file), [dir]: ms }).filter(([folder, taken]) => taken !== null && fs.existsSync(folder));
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeWhole(file, `${JSON.stringify(Object.fromEntries(kept), null, 2)}\n`);
  } catch {
    // A full disk, or a home nobody can write in.
  }
};

module.exports = { runTimeOf, keepRunTime };
