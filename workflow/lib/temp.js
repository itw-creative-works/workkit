/**
 * workflow/lib/temp.js: a write's temp file, `<file>.tmp.<pid>` beside the file
 * it becomes, the one home of that form, and the ones a killed write left. CJS, requiring only lib/run.js,
 * lib/proc-state.js and lib/read.js, so lib/link.js and lib/write.js share it.
 * Usage: const { tempOf, leftTemps } = require('../lib/temp');
 */

const path = require('path');
const { spawnSync } = require('./run');
const { namesIn } = require('./read');
const { pidAlive } = require('./proc-state');

// What a whole write's temp file puts between the file's name and the writing process's pid. Twin of
// hooks/mods/text.js's, with isTempName below: a copy of workflow/ alone loads this file, so change both together.
const TEMP_INFIX = '.tmp.';

/**
 * Whether a name is a write's temp file of the file named <base>, `<base>` TEMP_INFIX `<digits>`: the one judge
 * leftTemps and a work folder's emptiness (folderEmpty in hooks/mods/work.js) share.
 * @param {string} name a name in the folder
 * @param {string} base the file's own name
 * @returns {boolean}
 */
const isTempName = (name, base) => name.startsWith(`${base}${TEMP_INFIX}`) && /^\d+$/.test(name.slice(base.length + TEMP_INFIX.length));

/**
 * This process's temp file for a write of `file`.
 * @param {string} file
 * @returns {string} `<file>.tmp.<pid>`
 */
const tempOf = (file) => `${file}${TEMP_INFIX}${process.pid}`;

/**
 * The temp files killed writes of `file` left in its folder: each
 * `<name>.tmp.<digits>` whose process is gone (`pidAlive` in lib/proc-state.js).
 * One whose process still runs is a write in flight, so it is never among them.
 * @param {string} file
 * @returns {string[]} their paths, in name order; none when the folder is missing or not a folder (namesIn)
 * @throws {Error} the folder's read error, any other
 */
const leftTemps = (file) => {
  const dir = path.dirname(file);
  const base = path.basename(file);
  return namesIn(dir).filter((name) => isTempName(name, base) && !pidAlive(name.slice(base.length + TEMP_INFIX.length), spawnSync))
    .map((name) => path.join(dir, name));
};

module.exports = { TEMP_INFIX, isTempName, tempOf, leftTemps };
