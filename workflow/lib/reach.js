// workflow/lib/reach.js: the reach of a call from a repo, CJS: the repos the `workkit issue` verbs
// may write to and `safety:reach-guard` lets a pass reach, the one home of the rule.
// Usage: const { inReach } = require('../lib/reach');

const { repoSlug } = require('./repo');
const { readOrNull } = require('./read');
const { homeSlug, rosterRoots } = require('./settings');
const { userDir } = require('../user-dir');
const { configSlugSync, ghRepoIsHere } = require('../../hooks/mods/optin.js');

/**
 * Whether <slug> is in reach of a call from <root>, any letter case: the origin
 * slug of <root>, of a roster repo enabled and opted in (rosterRoots, each origin
 * read from its git config), or the home repo (`site.repo` of the machine's settings).
 * @param {string} slug owner/name
 * @param {string} root the caller's repo root
 * @returns {boolean|null} null when the roster does not parse and <slug> is neither <root>'s nor the home repo's
 */
const inReach = (slug, root) => {
  // The origin, never the remote gh takes (ghRepoSlug): from a fork clone, upstream is someone else's repo.
  if (ghRepoIsHere(slug, repoSlug(root)) || ghRepoIsHere(slug, homeSlug(userDir()))) return true;
  const roots = rosterRoots();
  if (roots === null) return null;
  return roots.some((dir) => ghRepoIsHere(slug, configSlugSync(dir, readOrNull, repoSlug)));
};

module.exports = { inReach };
