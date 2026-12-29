/**
 * workflow/lib/option.js: one option written in the machine's hand-edited
 * settings file (`<user dir>/settings.json`), every other key kept, for each
 * setup step whose answer is a setting.
 * Usage: const { writeOption } = require('../lib/option');
 */

const path = require('path');
const { isPlain } = require('../../hooks/mods/settings.js');
const { takeLock, dropLock, stateLockPath } = require('./lock');
const { editJson } = require('./write');

/** <value> with the option at <keys> set; a level that is null, false or not there reads as an empty one. */
const withOption = (value, [key, ...below], set) => {
  if (key === undefined) return set;
  const level = value === null || value === undefined || value === false ? {} : value;
  if (!isPlain(level)) throw new TypeError(`settings: what holds ${key} is not an object`);
  return { ...level, [key]: withOption(level[key], below, set) };
};

/**
 * Write one option under the state mutex every writer of the file takes. A failed take still writes.
 * @param {string} userDir the folder of the machine's settings file, which must be there
 * @param {string[]} keys the option's keys from the top, `['site', 'url']`
 * @param {*} value the JSON value written
 * @returns {Promise<boolean>} whether it was written; false after editJson's warning
 */
const writeOption = async (userDir, keys, value) => {
  const lock = stateLockPath(userDir);
  const locked = await takeLock(lock);
  const written = editJson(path.join(userDir, 'settings.json'), (top) => withOption(top, keys, value));
  if (locked) dropLock(lock);
  return written;
};

module.exports = { writeOption };
