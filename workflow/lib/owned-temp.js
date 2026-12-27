/**
 * workflow/lib/owned-temp.js: the name of a temp folder or file the kit owns,
 * `<prefix>workkit-<pid>-<tag>.<six characters>`, so a leftover says whose it
 * was, its tag a check no name made by anyone else passes.
 * CJS, requiring nothing beyond Node so workkit-core ships a copy (`owned-temp.cjs`).
 * Usage: const { ownedTemp, ownedFolder, tempOwner } = require('./owned-temp');
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

// A name the kit makes, whole, its pid and its tag: a folder or a file, the hand-over page alone with an extension, and a folder on its way out (removeSoon) with `.gone`.
const OWNED = /^.+workkit-([1-9]\d*)-([0-9a-f]{8})\.[A-Za-z0-9]{6}(?:\.html|\.gone)?$/;

/** The check tag of a pid's names: the first 8 hex digits of the SHA-1 of `workkit-<pid>`. */
const tagOf = (pid) => crypto.createHash('sha1').update(`workkit-${pid}`).digest('hex').slice(0, 8);

/**
 * A path in the temp folder this process owns, less its last six random
 * characters, which ownedFolder or the maker of a file adds.
 * @param {string} prefix what `ls` shows it is
 * @returns {string} `<temp folder>/<prefix>workkit-<pid>-<tag>.`
 */
const ownedTemp = (prefix) => path.join(os.tmpdir(), `${prefix}workkit-${process.pid}-${tagOf(process.pid)}.`);

/**
 * A new temp folder this process owns.
 * @param {string} prefix what `ls` shows it is
 * @returns {string} its path
 * @throws {Error} mkdtemp's
 */
const ownedFolder = (prefix) => fs.mkdtempSync(ownedTemp(prefix));

/**
 * The process a temp name the kit made (OWNED) belongs to.
 * @param {string} name a name in the temp folder
 * @returns {number|null} its pid, null for any other name, one with another pid's tag included
 */
const tempOwner = (name) => {
  const [, pid, tag] = OWNED.exec(name) ?? [];
  return pid !== undefined && tag === tagOf(pid) ? Number(pid) : null;
};

module.exports = { ownedTemp, ownedFolder, tempOwner };
