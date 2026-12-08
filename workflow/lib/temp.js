/**
 * workflow/lib/temp.js: a write's temp file, `<file>.tmp.<pid>` beside the file
 * it becomes, the one home of that form, and the ones a killed write left. CJS,
 * requiring only lib/regex.js, lib/run.js and lib/proc-state.js, so lib/link.js and lib/write.js share it.
 * Usage: const { tempOf, leftTemps } = require('../lib/temp');
 */

const fs = require('fs');
const path = require('path');
const { escapeRegex } = require('./regex');
const { spawnSync } = require('./run');
const { pidAlive } = require('./proc-state');

const TEMP_INFIX = '.tmp.';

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
 * @returns {string[]} their paths, in name order; none when the folder is missing or not a folder
 * @throws {Error} the folder's read error, any other
 */
const leftTemps = (file) => {
  const dir = path.dirname(file);
  const form = new RegExp(`^${escapeRegex(`${path.basename(file)}${TEMP_INFIX}`)}(\\d+)$`);
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return [];
    throw err;
  }
  return names.filter((name) => {
    const digits = form.exec(name)?.[1];
    return digits !== undefined && !pidAlive(digits, spawnSync);
  }).sort().map((name) => path.join(dir, name));
};

module.exports = { tempOf, leftTemps };
