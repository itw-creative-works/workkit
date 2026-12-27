// scripts/consumers.js: what the kit repo's own release hooks (after-release.js, after-publish.js)
// share: their checks before they start, the repos they visit, and the lines of one that needs attention.
// Usage: const { otherRepos, attentionBy, ATTENTION_LINES } = require('./consumers');

const fs = require('fs');
const { repoRoot } = require('../workflow/lib/git');
const { nativePath } = require('../workflow/lib/platform');
const { samePath } = require('../workflow/lib/attach');
const { rosterRoots, ROSTER_UNPARSED } = require('../workflow/lib/settings');

// The most of a program's lines a hook prints under a repo that needs attention.
const ATTENTION_LINES = 5;

/**
 * A hook's needs attention line, by its `say`: the repo and why, then the lines of the program that failed.
 * @param {function(string): void} say - the hook's line
 * @returns {function(string, string, string[]=): 'attention'} what the repo counts as
 */
const attentionBy = (say) => (repo, why, lines = []) => {
  say(`${repo}: needs attention (${why})`);
  for (const line of lines) say(`  ${line}`);
  return 'attention';
};

/**
 * Each opted-in repo on this machine's roster (rosterRoots, what `workkit repos` prints), in its
 * order, but the one that shipped, which the hook runs from.
 * @param {function(string): void} say - the hook's line
 * @param {string} event - the event the hook answers, for the line of a run by hand
 * @param {string} undone - what a refusal leaves undone, as its line ends
 * @returns {string[]|null} the repos' roots, or null once the line saying why there are none to visit is said
 */
const otherRepos = (say, event, undone) => {
  const self = repoRoot(process.cwd());
  if (self === null) {
    say(`${nativePath(process.cwd())} is in no git repo; the hook runs from the root of the repo that shipped, so nothing ran`);
    return null;
  }
  if (!process.env.WORKKIT_VERSION) {
    say(`WORKKIT_VERSION is unset; this runs only as the kit repo's ${event} hook, so ${undone}`);
    return null;
  }
  const roots = rosterRoots();
  if (roots === null) {
    say(`${ROSTER_UNPARSED}, so ${undone}`);
    return null;
  }
  return roots.filter((repo) => !samePath(fs.realpathSync(repo), fs.realpathSync(self)));
};

module.exports = { otherRepos, attentionBy, ATTENTION_LINES };
