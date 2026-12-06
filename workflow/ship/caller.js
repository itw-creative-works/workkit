// workflow/ship/caller.js: a repo's checks caller, the workflow whose `checks`
// job calls the kit's ci.yml and whose `release` job makes the ship's GitHub
// release: its path, the kit's workflow address, the two job checks (read through
// checksLeaves), and the two git reads the ship judges it by (the caller as
// committed, and whether it is pending).
// Usage: const { CALLER, KIT_WORKFLOWS, carriesCaller, hasReleaseJob, callerAtHead, callerPending } = require('./caller');

const { gitIn, textAt } = require('../lib/git');
const { endOf } = require('../lib/say');
const { checksLeaves, splitLeaf } = require('../lib/checks-leaves');

const CALLER = '.github/workflows/checks.yml';

// The kit's reusable workflows, as a caller's job `uses:` names them.
const KIT_WORKFLOWS = 'itw-creative-works/workkit/.github/workflows/';

/**
 * Whether a checks.yml carries the kit's caller, any version of it: a top-level
 * `checks` job whose own `uses:` is the kit's ci.yml at any ref, the job GitHub
 * reports as `checks / test`.
 * @param {string} text - the workflow file
 * @returns {boolean}
 */
const carriesCaller = (text) => checksLeaves(text).map(splitLeaf).some(({ keys, value }) => keys.length === 3
  && keys[0] === 'jobs' && keys[1] === 'checks' && keys[2] === 'uses'
  && value.startsWith(`${KIT_WORKFLOWS}ci.yml@`));

/**
 * Whether a checks.yml's top-level `jobs:` holds a job named `release`.
 * @param {string} text - the workflow file
 * @returns {boolean}
 */
const hasReleaseJob = (text) => checksLeaves(text).map(splitLeaf)
  .some(({ keys }) => keys[0] === 'jobs' && keys[1] === 'release');

/**
 * The caller's text as HEAD holds it, the file CI ran.
 * @param {string} root - the repo root
 * @returns {string|null} null when HEAD has no such file or the repo has no HEAD
 */
const callerAtHead = (root) => textAt(root, 'HEAD', CALLER);

/**
 * Whether the caller is changed, staged or untracked: `git status --porcelain`
 * prints a line for it, an untracked one shown whatever status.showUntrackedFiles says.
 * @param {string} root - the repo root
 * @returns {boolean}
 * @throws {Error} when git status fails, which a repo git already read never should
 */
const callerPending = (root) => {
  const res = gitIn(root, ['status', '--porcelain', '--untracked-files=normal', '--', CALLER], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (res.status !== 0) throw new Error(`git status ${endOf(res)}: ${(res.stderr || '').trim()}`);
  return res.stdout.trim() !== '';
};

module.exports = {
  CALLER, KIT_WORKFLOWS, carriesCaller, hasReleaseJob, callerAtHead, callerPending,
};
