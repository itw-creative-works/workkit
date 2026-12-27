/**
 * workflow/lib/day.js: a day in the local calendar, the one spelling the kit's
 * Node commands share for a dated line: a release heading, a publish commit,
 * a job's log stamp; and a moment to the minute, for a line that names one.
 * Usage: const { today, minuteOf } = require('../lib/day');
 */

const { pad } = require('../../hooks/mods/log.js');

/**
 * The local date of <now>, as `date '+%Y-%m-%d'` prints it.
 * @param {Date} [now] today's moment by default
 * @returns {string}
 */
const today = (now = new Date()) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

/**
 * The local date and time of <at>, to the minute: `2026-01-31 09:05`.
 * @param {Date} at
 * @returns {string}
 */
const minuteOf = (at) => `${today(at)} ${pad(at.getHours())}:${pad(at.getMinutes())}`;

module.exports = { today, minuteOf };
