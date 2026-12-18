// workflow/ship/merge.js: the ship's branch path, a library of the ship program
// (ship.js): the default branch, the branch's pull request opened when none is,
// its merge as a merge commit carrying the work subject and the `Fixes` lines,
// then the clone moved onto the merge. `gh` is called by name, so in a cloud
// session the shim serves each `pr` call over REST (workflow/identity/rest-pr.js).
// Usage: const { defaultBranch, landed, workLines, prOf, openPr, mergePr, followMerge } = require('./merge');

const { gitIn, gitLine, githubRepo } = require('../lib/git');
const { endOf } = require('../lib/say');
const { runGh, ghSaid } = require('../public/lib');
const { parseJson, isPlain } = require('../../hooks/mods/settings.js');
const { closedIssues } = require('../../hooks/mods/commit-gate/checks.js');
const { RELEASE_SUBJECT } = require('../../hooks/mods/release-taken.js');

/**
 * The repo's default branch: GitHub's answer, else origin/HEAD's, else the one
 * origin itself names (`git ls-remote --symref`).
 * @param {string} root - the repo root
 * @returns {string|null} null when none of them answers
 */
const defaultBranch = (root) => {
  const { branch } = githubRepo(root);
  if (branch) return branch;
  const res = gitIn(root, ['ls-remote', '--symref', 'origin', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const named = res.status === 0 ? /^ref: refs\/heads\/(\S+)\s+HEAD$/m.exec(res.stdout) : null;
  return named ? named[1] : null;
};

/**
 * Whether HEAD already sits in origin's default branch, origin fetched first:
 * the branch's work is merged there.
 * @param {string} root - the repo root
 * @param {string} base - the default branch
 * @returns {boolean}
 */
const landed = (root, base) => {
  gitIn(root, ['fetch', '--quiet', 'origin', base], { stdio: 'ignore' });
  return gitIn(root, ['merge-base', '--is-ancestor', 'HEAD', `refs/remotes/origin/${base}`], { stdio: 'ignore' }).status === 0;
};

/**
 * The branch's merge title and body: the subject of its newest commit that is no
 * release commit, and one `Fixes #N` line for each issue its commits close.
 * @param {string} root - the repo root
 * @param {string} base - the default branch
 * @returns {{subject: string, body: string}}
 */
const workLines = (root, base) => {
  const res = gitIn(root, ['log', `refs/remotes/origin/${base}..HEAD`, '--format=%s%x1f%B%x1e'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const commits = res.status === 0 ? res.stdout.split('\x1e').map((r) => r.trim()).filter(Boolean).map((r) => r.split('\x1f')) : [];
  const work = commits.find(([subject]) => !RELEASE_SUBJECT.test(subject));
  const fixes = [...new Set(commits.flatMap(([, body = '']) => closedIssues(body)))].sort((a, b) => a - b);
  return { subject: work ? work[0] : gitLine(root, ['log', '-1', '--format=%s']) ?? '', body: fixes.map((n) => `Fixes #${n}`).join('\n') };
};

/**
 * The open pull request whose head is <branch>: `{pr}`, `{}` for none, or `{said}` when gh could not tell.
 * @param {string} root - the repo root
 * @param {string} branch - the head
 * @returns {{pr?: {number: string, url: string}, said?: string}}
 */
const prOf = (root, branch) => {
  const res = runGh(['pr', 'list', '--head', branch, '--state', 'open', '--json', 'number,url', '--limit', '1'], { cwd: root });
  if (!res.ok) return { said: `gh pr list --head ${branch} failed: ${ghSaid(res)}` };
  const list = parseJson(res.stdout);
  if (!Array.isArray(list)) return { said: `gh pr list --head ${branch} answered no PR list` };
  return isPlain(list[0]) ? { pr: { number: String(list[0].number), url: String(list[0].url) } } : {};
};

/**
 * The open pull request whose head is <branch> (prOf), opened from it when none is.
 * @param {string} root - the repo root
 * @param {{branch: string, base: string, subject: string, body: string}} pr - the head, base, title and body
 * @param {function(string): void} say - the ship's line
 * @returns {{number: string, url: string}|null} null with why said
 */
const openPr = (root, { branch, base, subject, body }, say) => {
  const found = prOf(root, branch);
  if (found.pr || found.said) {
    if (found.said) say(found.said);
    else say(`PR #${found.pr.number} is open for ${branch}: ${found.pr.url}`);
    return found.pr ?? null;
  }
  const made = runGh(['pr', 'create', '--title', subject, '--body', body || subject, '--base', base, '--head', branch], { cwd: root });
  if (!made.ok) {
    say(`gh pr create failed: ${ghSaid(made)}, so no PR was opened for ${branch}`);
    return null;
  }
  const opened = prOf(root, branch);
  if (!opened.pr) {
    say(opened.said ?? `gh pr create answered, but no open PR for ${branch} was found`);
    return null;
  }
  say(`opened PR #${opened.pr.number}: ${opened.pr.url}`);
  return opened.pr;
};

/**
 * The pull request merged as a merge commit, never a squash, so the shas the
 * CHANGELOG's links name land on the default branch as they are.
 * @param {string} root - the repo root
 * @param {string} number - the pull request
 * @param {{subject: string, body: string}} lines - workLines' answer
 * @param {function(string): void} say - the ship's line
 * @returns {number} 0, or 1 with why said
 */
const mergePr = (root, number, { subject, body }, say) => {
  const res = runGh(['pr', 'merge', number, '--merge', '--delete-branch', '--subject', subject, '--body', body], { cwd: root });
  if (!res.ok) {
    say(`gh pr merge ${number} failed: ${ghSaid(res)}, so nothing was merged`);
    return 1;
  }
  // A merge that leaves its branch says so (a cloud session cannot delete one).
  if (res.stderr.trim() !== '') process.stderr.write(`${res.stderr.trim()}\n`);
  say(`merged #${number}`);
  return 0;
};

/**
 * The clone moved onto the merge: a cloud session fast-forwards its own branch to
 * the default branch, a machine checks the default branch out and pulls it.
 * @param {string} root - the repo root
 * @param {string} base - the default branch
 * @param {boolean} cloud - whether this is a cloud session
 * @param {function(string): void} say - the ship's line
 * @returns {number} 0, or 1 with why said
 */
const followMerge = (root, base, cloud, say) => {
  const steps = cloud
    ? [['pull', '--ff-only', 'origin', base]]
    : [['checkout', base], ['pull', '--ff-only', 'origin', base]];
  for (const args of steps) {
    const res = gitIn(root, args, { stdio: 'inherit' });
    if (res.status !== 0) {
      say(`git ${args.join(' ')} ${endOf(res)}, so the clone is not on the merge`);
      return 1;
    }
  }
  return 0;
};

module.exports = {
  defaultBranch, landed, workLines, prOf, openPr, mergePr, followMerge,
};
