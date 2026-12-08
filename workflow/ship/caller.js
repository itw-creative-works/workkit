// workflow/ship/caller.js: a repo's checks caller, the workflow whose `checks`
// job calls the kit's ci.yml and whose `release` job makes the ship's GitHub
// release: its path, its old path the heal moves it from, the check it reports,
// the kit's workflow address, the kit's own repo's form of it, the job checks
// (read through checksLeaves), whether a checks.yml is one the kit wrote, and the
// two git reads the ship judges it by (the caller as committed, and the paths of
// it still pending).
// Usage: const { CALLER, RETIRED_CALLER, CALLER_CHECK, KIT_WORKFLOWS, ownCaller, carriesCaller, preCaller, kitWroteChecks, hasReleaseJob, callerAtHead, callerPending } = require('./caller');

const { gitIn, textAt } = require('../lib/git');
const { endOf } = require('../lib/say');
const { checksLeaves, splitLeaf } = require('../lib/checks-leaves');

const CALLER = '.github/workflows/workkit-checks.yml';

// The caller's old name: read only where the old caller is moved away.
const RETIRED_CALLER = '.github/workflows/checks.yml';

// A line of the header the kit's standalone checks.yml carried before the caller
// existed: the one mark of that file, which the heal retires with the caller.
const PRE_CALLER_MARK = '# Installed once by workflow/standards.sh; after that this copy is the repo\'s';

// The check the caller's `checks` job reports, the one branch protection requires.
const CALLER_CHECK = 'checks / test';

// The kit's reusable workflows, as a caller's job `uses:` names them.
const KIT_WORKFLOWS = 'itw-creative-works/workkit/.github/workflows/';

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
 * Whether a workflow file carries the kit's caller, any version of it: a top-level
 * `checks` job whose own `uses:` is the kit's ci.yml at any ref, the job GitHub
 * reports as `checks / test`. In the kit's own repo its local ci.yml is the kit's too.
 * @param {string} text - the workflow file
 * @param {boolean} [kit] - the file is the kit's own repo's
 * @returns {boolean}
 */
const carriesCaller = (text, kit) => checksLeaves(text).map(splitLeaf).some(({ keys, value }) => keys.length === 3
  && keys[0] === 'jobs' && keys[1] === 'checks' && keys[2] === 'uses'
  && (value.startsWith(`${KIT_WORKFLOWS}ci.yml@`) || (kit === true && value === `${OWN_WORKFLOWS}ci.yml`)));

/**
 * Whether a workflow file is the kit's standalone checks.yml from before the
 * caller: its leading comment lines hold PRE_CALLER_MARK.
 * @param {string} text - the workflow file
 * @returns {boolean}
 */
const preCaller = (text) => {
  for (const line of text.split(/\r?\n/)) {
    if (line.trimEnd() === PRE_CALLER_MARK) return true;
    if (!line.startsWith('#')) return false;
  }
  return false;
};

/**
 * Whether a checks.yml is one the kit wrote, so the heal retires it: any
 * version of the caller, or the standalone suite from before it.
 * @param {string} text - the workflow file
 * @returns {boolean}
 */
const kitWroteChecks = (text) => carriesCaller(text) || preCaller(text);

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
 * The caller's paths still pending: CALLER when it is changed, staged or untracked,
 * and RETIRED_CALLER when its removal is pending and its HEAD blob is one the kit
 * wrote (kitWroteChecks). A repo's own checks.yml is never pending.
 * @param {string} root - the repo root
 * @returns {string[]} empty when none is
 * @throws {Error} when git status fails, which a repo git already read never should
 */
const callerPending = (root) => {
  const res = gitIn(root, ['status', '--porcelain', '--no-renames', '--untracked-files=normal', '--', CALLER, RETIRED_CALLER], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (res.status !== 0) throw new Error(`git status ${endOf(res)}: ${(res.stderr || '').trim()}`);
  const lines = res.stdout.split('\n').filter(Boolean);
  const pending = lines.some((line) => line.slice(3) === CALLER) ? [CALLER] : [];
  const removed = lines.some((line) => line.slice(3) === RETIRED_CALLER && line.slice(0, 2).includes('D'));
  const old = removed ? textAt(root, 'HEAD', RETIRED_CALLER) : null;
  if (old !== null && kitWroteChecks(old)) pending.push(RETIRED_CALLER);
  return pending;
};

module.exports = {
  CALLER, RETIRED_CALLER, CALLER_CHECK, KIT_WORKFLOWS, ownCaller, carriesCaller, preCaller, kitWroteChecks, hasReleaseJob, callerAtHead, callerPending,
};
