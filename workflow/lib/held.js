/**
 * workflow/lib/held.js: a file step on a run's files tried again while Windows
 * holds the file for another process (whole-write.js's `whileHeld`), and a file
 * removed that way, CJS, requiring only lib/whole-write.js, so the run modules
 * below and above each other share it.
 * Usage: const { whileHeld, removeHeld } = require('./held');
 */

const fs = require('fs');
const { whileHeld } = require('./whole-write');

/**
 * <file> removed, none there is no error, riding out another process's hold (whileHeld);
 * with <when>, only on a try that finds it true, so a hold that outlasts the check sees it again.
 * @param {string} file
 * @param {{when?: function(): boolean, platform?: string}} [opts] the guard, every try's; the platform, whileHeld's seam
 */
const removeHeld = (file, { when = () => true, platform } = {}) => whileHeld(() => {
  if (when()) fs.rmSync(file, { force: true });
}, { platform });

module.exports = { whileHeld, removeHeld };
