/**
 * workflow/cloud/stay.js: a test run that would go to cloud sessions and stays
 * here (docs/tests.md § A run in the cloud): its one line, and the one rule on
 * the errors that keep it here.
 * Usage: const { Refused, isFromOutside, stay, stayFor } = require('./stay');
 */

const os = require('os');
const { sayAs } = require('../lib/say');

const say = sayAs('cloud');

/** A step git or the network refused, its words the line's. */
class Refused extends Error {}

/**
 * Whether an error is git's, the network's or this computer's (a full disk, a folder nobody can write in), never a bug of the kit's own.
 * @param {Error} err
 * @returns {boolean}
 */
const isFromOutside = (err) => err instanceof Refused || Object.hasOwn(os.constants.errno, err.code);

/**
 * The line of a run that stays here.
 * @param {string} cause
 * @param {string} [more] what the line ends on
 * @returns {null} so its caller answers that no part of it goes
 */
const stay = (cause, more = '') => {
  say(`${cause}, so this run stays here${more}`);
  return null;
};

/**
 * The rule on an error in planning or sending: one from outside the kit keeps the run here after its line.
 * @param {Error} err
 * @returns {null}
 * @throws {Error} err itself, when it is a bug, or a setting that does not fit
 */
const stayFor = (err) => {
  if (!isFromOutside(err)) throw err;
  return stay(err.message);
};

module.exports = {
  Refused, isFromOutside, stay, stayFor,
};
