/**
 * workflow/workkit/repos.js: `workkit repos`, the opted-in repos on this
 * machine's roster (rosterRoots), one absolute path per line in the roster's
 * order. It reads only, and fires no hook.
 * Usage: const { repos } = require('./repos');
 */

const { error } = require('../lib/voice');
const { writeOut } = require('../lib/say');
const { rosterRoots, ROSTER_UNPARSED } = require('../lib/settings');

/**
 * Print each opted-in roster repo's path on stdout.
 * @returns {number} 0, or 1 with one stderr line when the roster does not parse
 */
const repos = () => {
  const roots = rosterRoots();
  if (roots === null) {
    error(`repos: ${ROSTER_UNPARSED}, so no repo is listed`);
    return 1;
  }
  if (roots.length > 0) writeOut(`${roots.join('\n')}\n`);
  return 0;
};

module.exports = { repos };
