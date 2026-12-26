// workflow/lib/reach.js: the reach of a call from a repo, CJS: the repos the `workkit issue` verbs
// may write to, `safety:reach-guard` lets a pass reach and `safety:spec-guard` asks the issue format on. The
// rule is takesPart's (hooks/mods/optin.js), bound here to this machine's folder and its disk.
// Usage: const { inReach } = require('../lib/reach');

const { repoSlug } = require('./repo');
const { readOrNull } = require('./read');
const { home } = require('./records');
const { takesPartSync } = require('../../hooks/mods/optin.js');

/**
 * Whether <slug> is in reach of a call from <root> (takesPart), any letter case.
 * @param {string} slug owner/name
 * @param {string} root the caller's repo root
 * @returns {boolean|null} null when the roster does not parse and <slug> is neither <root>'s nor the home repo's
 */
const inReach = (slug, root) => takesPartSync(slug, root, { machine: home(), read: readOrNull, slugOf: repoSlug });

module.exports = { inReach };
