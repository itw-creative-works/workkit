/**
 * workflow/cloud/starts.js: the sessions this computer started in the last hour
 * (docs/tests.md § A run in the cloud), so they stay within tests.cloud.maxPerHour:
 * a run takes its starts before its code goes up, and gives back those that
 * started no session; and how often it looks for what the started ones bring.
 * Usage: const { takeStarts, giveBack, pollInterval } = require('./starts');
 */

const path = require('path');
const { msOf } = require('../lib/bounded');
const { takeLock, dropLock } = require('../lib/lock');
const { readJsonOrNull } = require('../lib/read');
const { sayAs } = require('../lib/say');
const { writeWhole } = require('../lib/write');
const { cacheDirOf } = require('../../hooks/mods/log.js');
const { shellEnvOf } = require('../../hooks/mods/markers.js');
const { plural } = require('../../hooks/mods/text.js');

const MINUTE = 60000;
const HOUR = 60 * MINUTE;

// The ms between two looks at the parts' branches, unless WORKKIT_CLOUD_POLL_INTERVAL sets it.
const POLL_INTERVAL = 5000;

/**
 * The time of each start of the last hour, the oldest first, changed under a lock, since runs beside each other take theirs.
 * A file of another shape counts as empty.
 * @param {function(number[]): number[]} change their new list, of the one there is
 */
const changeStarts = async (change) => {
  const file = path.join(cacheDirOf(shellEnvOf(process.env, process.platform)), 'cloud-starts.json');
  const lock = `${file}.lock`;
  const isLocked = await takeLock(lock);
  try {
    const held = readJsonOrNull(file);
    const starts = Array.isArray(held) ? held.filter((at) => at > Date.now() - HOUR) : [];
    writeWhole(file, `${JSON.stringify(change(starts))}\n`);
  } finally {
    if (isLocked) dropLock(lock);
  }
};

/**
 * A run's starts taken from the hour's number, all of them or none.
 * @param {number} of how many it needs, never over `maxPerHour`
 * @param {number} maxPerHour the most this computer starts in an hour
 * @returns {Promise<{held: number, free: number}|null>} null once they are noted; else the hour's starts and the minutes until these fit
 */
const takeStarts = async (of, maxPerHour) => {
  let full = null;
  await changeStarts((starts) => {
    // They fit once so many of the oldest are an hour old.
    const over = starts.length + of - maxPerHour;
    if (over <= 0) return [...starts, ...Array(of).fill(Date.now())];
    full = { held: starts.length, free: Math.ceil((starts[over - 1] + HOUR - Date.now()) / MINUTE) };
    return starts;
  });
  return full;
};

/**
 * Gives back a run's starts that made no session: the newest, since a run's own are. Where they stay counted a line says so.
 * @param {number} many
 * @returns {Promise<void>}
 */
const giveBack = (many) => changeStarts((starts) => starts.slice(0, Math.max(0, starts.length - many)))
  .catch((err) => sayAs('cloud')(`${many} start${plural(many)} that made no session still count for the hour (${err.message})`));

/**
 * The ms between two looks at the parts' branches. A run asks it before it takes its starts, for its refusal alone.
 * @param {object} env the variables
 * @returns {number}
 * @throws {Error} msOf's line for a value outside the rule
 */
const pollInterval = (env) => msOf(env, 'WORKKIT_CLOUD_POLL_INTERVAL', POLL_INTERVAL);

module.exports = { takeStarts, giveBack, pollInterval };
