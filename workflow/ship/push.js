// workflow/ship/push.js: the ship's push, a library of the ship program (ship.js):
// the current branch to `origin` under the same name, `-u` when it has no upstream,
// git's output passed through, so git's own `pre-push` hook judges it as any push.
// A branch origin already holds is no push.
// Usage: const { pushPending, gitPush } = require('./push');

const {
  headSha, currentBranch, gitIn, gitLine,
} = require('../lib/git');
const { endOf } = require('../lib/say');

/**
 * Whether the branch HEAD is on holds a commit origin's copy of it lacks; a
 * branch origin has never seen holds one.
 * @param {string} root - the repo root
 * @returns {boolean}
 */
const pushPending = (root) => {
  const branch = currentBranch(root);
  return branch !== null && gitLine(root, ['rev-list', '--count', `refs/remotes/origin/${branch}..HEAD`]) !== '0';
};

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

module.exports = { pushPending, gitPush };
