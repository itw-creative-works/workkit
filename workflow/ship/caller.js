// workflow/ship/caller.js: a repo's checks caller, the workflow whose `checks`
// job calls the kit's ci.yml and whose `release` job makes the ship's GitHub
// release: its path (whose home is hooks/mods/generated.js), the check it
// reports, the kit's workflow address, the kit's own repo's form of it, the job
// checks (read through checksLeaves), and the two git reads the ship judges it
// by (the caller as committed, and whether it is still pending).
// Usage: const { CALLER, CALLER_CHECK, ownCaller, hasReleaseJob, callerAtHead, callerPending } = require('./caller');

const { gitIn, textAt } = require('../lib/git');
const { endOf } = require('../lib/say');
const { checksLeaves, splitLeaf } = require('../lib/checks-leaves');
const { KIT_REPO } = require('../../hooks/mods/optin.js');
const { CALLER } = require('../../hooks/mods/generated.js');

// The check the caller's `checks` job reports, the one branch protection requires.
const CALLER_CHECK = 'checks / test';

// The kit's reusable workflows, as a caller's job `uses:` names them.
const KIT_WORKFLOWS = `${KIT_REPO}/.github/workflows/`;

// The same workflows as the kit's own repo calls them: by path, from the commit under test.
const OWN_WORKFLOWS = './.github/workflows/';

// A kit workflow at main, as the template's `uses:` lines name one.
const AT_MAIN = new RegExp(`${KIT_WORKFLOWS.replaceAll('.', '\\.')}([^@\\s]+)@main`, 'g');

/**
 * The caller's text as the kit's own repo runs it: each kit workflow the
 * template calls at main called by local path instead.
 * @param {string} text - the caller as every other repo runs it
 * @returns {string}
 */
const ownCaller = (text) => text.replace(AT_MAIN, `${OWN_WORKFLOWS}$1`);

/**
 * Whether a workflow file's top-level `jobs:` holds a job named `release`.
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
 * Whether CALLER is still pending: changed, staged or untracked.
 * @param {string} root - the repo root
 * @returns {boolean}
 * @throws {Error} when git status fails, which a repo git already read never should
 */
const callerPending = (root) => {
  const res = gitIn(root, ['status', '--porcelain', '--no-renames', '--untracked-files=normal', '--', CALLER], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (res.status !== 0) throw new Error(`git status ${endOf(res)}: ${(res.stderr || '').trim()}`);
  return res.stdout.trim() !== '';
};

module.exports = {
  CALLER, CALLER_CHECK, ownCaller, hasReleaseJob, callerAtHead, callerPending,
};
