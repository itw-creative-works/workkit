// workflow/ship/push.js: the ship's push, a library of the ship program (ship.js):
// the current branch to `origin` under the same name, `-u` when it has no upstream,
// git's output passed through, so git's own `pre-push` hook judges it as any push.
// A branch origin already holds is no push.
// Usage: const { aheadCount, pushPending, gitPush } = require('./push');

const {
  headSha, currentBranch, gitIn, gitLine, hasOrigin,
} = require('../lib/git');
const { endOf } = require('../lib/say');

/**
 * The commits the branch HEAD is on holds that origin's copy of it lacks: 0
 * where nothing can be pushed (HEAD on no branch or with no commit, or no
 * `origin` remote, hasOrigin), null for a branch origin has never seen.
 * @param {string} root - the repo root
 * @returns {number|null}
 */
const aheadCount = (root) => {
  const branch = currentBranch(root);
  if (branch === null || headSha(root) === null || !hasOrigin(root)) return 0;
  const count = gitLine(root, ['rev-list', '--count', `refs/remotes/origin/${branch}..HEAD`]);
  return count === null ? null : Number(count);
};

/**
 * Whether the branch HEAD is on holds a commit origin's copy of it lacks
 * (aheadCount); a branch origin has never seen holds one, a repo with no
 * commit none. A repo with no `origin` holds one, so its push runs and fails loudly.
 * @param {string} root - the repo root
 * @returns {boolean}
 */
const pushPending = (root) => !hasOrigin(root) || aheadCount(root) !== 0;

/**
 * The branch HEAD is on pushed to origin.
 * @param {string} root - the repo root
 * @param {function(string): void} say - the ship's line
 * @returns {{sha: string, branch: string}|null} what was pushed, or null with why said
 */
const gitPush = (root, say) => {
  const branch = currentBranch(root);
  if (branch === null) {
    say('HEAD is on no branch, so nothing was pushed');
    return null;
  }
  const upstream = gitLine(root, ['rev-parse', '-q', '--verify', `${branch}@{upstream}`]);
  const res = gitIn(root, ['push', ...(upstream ? [] : ['-u']), 'origin', branch], { stdio: 'inherit' });
  if (res.status !== 0) {
    say(`git push ${endOf(res)}, so ${branch} was not pushed`);
    return null;
  }
  const sha = headSha(root);
  say(`pushed ${sha} to origin/${branch}`);
  return { sha, branch };
};

module.exports = {
  aheadCount, pushPending, gitPush,
};
