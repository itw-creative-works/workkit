/**
 * workflow/lib/read.js: the one read of a file that may not be there, as text
 * (an unreadable one null, or a throw) or as JSON, whether it holds a given text, whether anything is there at all, the names a folder
 * holds and the plain files under it, for the kit's Node scripts; every caller keeps its own reaction to null.
 * The one listing rule: a folder not there, or no folder, lists nothing; one that cannot be read throws.
 * Usage: const { readOrNull, isSameText, readIfThere, readJsonOrNull, present, gone, namesIn, entriesIn, filesUnder } = require('../lib/read');
 */

const fs = require('fs');
const path = require('path');

/**
 * A file's text, or null when it cannot be read.
 * @param {string} file
 * @returns {string|null}
 */
const readOrNull = (file) => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
};

/**
 * Whether a file read is the text it should hold, whatever line ends git
 * checked it out with: a Windows checkout may give `\r\n`.
 * @param {string|null} held the file's text (readOrNull), null for none
 * @param {string} want
 * @returns {boolean}
 */
const isSameText = (held, want) => held !== null && held.replaceAll('\r', '') === want.replaceAll('\r', '');

/**
 * A file's text, or null only when no file is there, so a caller that writes
 * the file back never takes one it could not read for an absent one.
 * @param {string} file
 * @returns {string|null}
 * @throws {Error} a file that is there but could not be read
 */
const readIfThere = (file) => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (cause) {
    if (cause.code === 'ENOENT' || cause.code === 'ENOTDIR') return null;
    throw new Error(`${file} is there but could not be read`, { cause });
  }
};

/**
 * A file's parsed JSON, or null when it cannot be read or does not parse.
 * @param {string} file
 * @returns {*}
 */
const readJsonOrNull = (file) => {
  const text = readOrNull(file);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/**
 * Whether anything is at `p`, a dangling link included: the shell's `-e || -L`.
 * @param {string} p
 * @returns {boolean}
 */
const present = (p) => {
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
};

/**
 * Whether a read error means the path is not there or is no folder: the one listing rule lists nothing for it, and
 * throws any other.
 * @param {Error} err
 * @returns {boolean}
 */
const gone = (err) => err.code === 'ENOENT' || err.code === 'ENOTDIR';

// A folder's entries (readdirSync with <options>) under the listing rule (gone).
const listed = (dir, options) => {
  try {
    return fs.readdirSync(dir, options);
  } catch (err) {
    if (gone(err)) return [];
    throw err;
  }
};

/**
 * The names in a folder, sorted, so two reads of one folder compare; none when it is not there or is no folder.
 * @param {string} dir
 * @returns {string[]}
 * @throws {Error} the read error of a folder that cannot be read
 */
const namesIn = (dir) => listed(dir).sort();

// A folder's entries with their types (fs.Dirent), in name order, under the listing rule (gone).
const entriesIn = (dir) => listed(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));

/**
 * Every plain file under `root`, as `find -type f` lists them: a link is no
 * file, a linked folder is never walked (the root included), and a name
 * `skipName` answers true for is neither listed nor walked into. A root that is
 * not there holds nothing (entriesIn).
 * @param {string} root
 * @param {(name: string) => boolean} [skipName]
 * @returns {string[]} the files' paths, `root` joined in front, in name order
 * @throws {Error} the read error of a folder under it, the root included, that cannot be read
 */
const filesUnder = (root, skipName = () => false) => {
  const walk = (dir) => entriesIn(dir).flatMap((entry) => {
    if (skipName(entry.name)) return [];
    const at = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(at);
    return entry.isFile() ? [at] : [];
  });
  try {
    return fs.lstatSync(root).isDirectory() ? walk(root) : [];
  } catch (err) {
    if (gone(err)) return [];
    throw err;
  }
};

module.exports = {
  readOrNull, isSameText, readIfThere, readJsonOrNull, present, gone, namesIn, entriesIn, filesUnder,
};
