/**
 * workflow/cloud/parcel.js: what travels between this computer and the cloud
 * sessions of a test run, as branches of the private home repo (docs/tests.md
 * § A run in the cloud): the sent one with `code/`, `kit/`, `run.json` and, for
 * the repos the code needs beside it (beside.js), `beside/<n>/`, made
 * in a scratch repo so the repo's own index, branches and hooks stay as they are;
 * each part's with its result; and the end of both, at a run's end and in the daily cleanup.
 * Usage: const { pack, push, partsThere, readResult, drop, sweepBranches } = require('./parcel');
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { bounded } = require('../lib/bounded');
const {
  gitAnswer, gitIn, gitLine, makeCommit, textAt,
} = require('../lib/git');
const { ownedFolder } = require('../lib/owned-temp');
const { nativePath } = require('../lib/platform');
const { readOrNull } = require('../lib/read');
const { withScratch } = require('../lib/scratch');
const { diskTree } = require('../lib/tree-hash');
const { remoteUrl, slug } = require('../home/options');
const {
  newRun, partBranch, runOfBranch, sentBranch,
} = require('./names');
const { cloudSettings, providerOf } = require('./provider');
const { Refused, isFromOutside } = require('./stay');
const { parseJson } = require('../../hooks/mods/settings.js');

// How long one call to the home repo may take, but the push of a run (LIMITS in send.js).
const CALL_MS = 30000;

// The age from which a branch is a killed run's: no run lasts so long.
const LEFT_MS = 2 * 3600000;

// A run's branches, the sent one and each part's, by its id or by `*` for every run's.
const HEADS = 'refs/heads/';
const branchesOf = (name) => [`${HEADS}${sentBranch(name)}`, `${HEADS}${partBranch(name, '*')}`];

// No clean-up of git's own in a scratch repo, and none of a person's hooks at a push from it.
const QUIET = ['-c', 'gc.auto=0', '-c', 'maintenance.auto=false', '-c', `core.hooksPath=${os.devNull}`];

const answerOf = (res) => gitAnswer(res, (cause) => new Refused(`git failed: ${cause}`));

const git = (repo, args, options = {}) => answerOf(gitIn(repo, [...QUIET, ...args], { encoding: 'utf8', ...options }));

/** git over the network, awaited, so a signal is heard meanwhile; `stop` ends it, and nobody is asked for a password. */
const gitNet = async (repo, args, { bound = CALL_MS, stop } = {}) => answerOf(await bounded('git', ['-C', repo, ...QUIET, ...args], {
  bound, signal: stop, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
}));

/** An empty repo in the folder `dir`. */
const newRepo = (dir) => {
  git(dir, ['init', '-q', '--bare', '--template=']);
  return dir;
};

/** A folder's tree in a scratch repo, less what its own `.gitignore` names, and its own git's list of what stays here. */
const folderTree = (repo, folder) => {
  const env = { ...process.env, GIT_DIR: repo, GIT_WORK_TREE: folder, GIT_INDEX_FILE: path.join(repo, 'kit-index') };
  const exclude = path.resolve(folder, gitLine(folder, ['rev-parse', '--git-path', 'info/exclude']) ?? '');
  fs.mkdirSync(path.join(repo, 'info'));
  fs.writeFileSync(path.join(repo, 'info', 'exclude'), readOrNull(exclude) ?? '');
  git(folder, ['add', '-A'], { env });
  return git(folder, ['write-tree'], { env });
};

/** The code of a repo beside the run's as it stands on the disk, the name of a tree in its own objects. */
const codeTree = (root) => {
  const tree = diskTree(root);
  if (tree === null) throw new Refused(`git cannot take the code of ${nativePath(root)}`);
  return tree;
};

/** The trees of the repos beside the code as one, each under its number in run.json; none where the code needs no other. */
const besideTree = (repo, beside) => (beside.length === 0 ? {} : {
  beside: { tree: git(repo, ['mktree'], { input: beside.map((root, i) => `040000 tree ${codeTree(root)}\t${i}\n`).join('') }) },
});

/**
 * The branch of a run made, one commit with no parent, in a scratch repo that borrows the objects of the repos it sends.
 * @param {{root: string, code: string, beside: string[], kit: string, run: object}} what the repo's root, its tree as diskTree
 *   took it, the roots of the repos it needs beside it, the kit's, and `run.json`'s content:
 *   `{ id, of, times, slug, at, folder, args, node, beside, links }`
 * @returns {{name: string, branch: string, commit: string, url: string, repo: string}} the run's id, its branch, the home
 *   repo's address, and the scratch repo, which `drop` removes
 * @throws {Refused} a step git refused
 */
const pack = ({
  root, code, beside, kit, run,
}) => {
  const repo = ownedFolder('workkit-parcel.');
  try {
    newRepo(repo);
    const objects = [root, ...beside].map((each) => git(each, ['rev-parse', '--path-format=absolute', '--git-path', 'objects']));
    fs.writeFileSync(path.join(repo, 'objects', 'info', 'alternates'), objects.map((folder) => `${folder}\n`).join(''));
    const held = {
      ...besideTree(repo, beside), code: { tree: code }, kit: { tree: folderTree(repo, kit) }, 'run.json': JSON.stringify(run),
    };
    const name = newRun();
    const commit = makeCommit(git, repo, held, `test run ${name}`);
    return {
      name, branch: sentBranch(name), commit, url: remoteUrl(slug()), repo,
    };
  } catch (err) {
    fs.rmSync(repo, { recursive: true, force: true });
    throw err;
  }
};

/**
 * The run's branch pushed to the home repo.
 * @param {object} parcel pack's answer
 * @param {{bound?: number}} [options] the milliseconds it may take
 * @returns {Promise<void>}
 * @throws {Refused} why it is not there
 */
const push = async ({
  repo, url, commit, branch,
}, options) => {
  await gitNet(repo, ['push', '-q', url, `${commit}:${HEADS}${branch}`], options);
};

/** The home repo's branches by pattern: each one's commit by its name. */
const branchesAt = async (repo, url, patterns, options) => {
  const said = await gitNet(repo, ['ls-remote', url, ...patterns], options);
  return new Map(said.split('\n').filter(Boolean).map((line) => line.split('\t')).map(([commit, ref]) => [ref.slice(HEADS.length), commit]));
};

/**
 * The parts whose branch is there: one commit once its session started, another once its result is in.
 * @param {object} parcel pack's answer
 * @param {{stop?: AbortSignal}} [options] what ends the call
 * @returns {Promise<Map<number, string>>} each part's commit by its index
 * @throws {Refused} a home repo that did not answer
 */
const partsThere = async ({ repo, url, name }, options) => {
  const there = await branchesAt(repo, url, [`${HEADS}${partBranch(name, '*')}`], options);
  return new Map([...there].map(([branch, commit]) => [runOfBranch(branch).index, commit]));
};

/**
 * What a part's branch holds.
 * @param {object} parcel pack's answer
 * @param {number} index the part
 * @param {{stop?: AbortSignal}} [options] what ends the call
 * @returns {Promise<object|null>} result.json's `{ tree, code, fault }` with the texts `output` and `ends`, `fault` its own for one
 *   that does not read; null for a part that only started
 * @throws {Refused} a branch that could not be read
 */
const readResult = async ({ repo, url, name }, index, options) => {
  const held = `refs/parts/${index}`;
  await gitNet(repo, ['fetch', '-q', '--no-tags', '--no-write-fetch-head', url, `+${HEADS}${partBranch(name, index)}:${held}`], options);
  const text = textAt(repo, held, 'result.json');
  if (text === null) return null;
  return {
    fault: 'its result does not read', ...parseJson(text), output: textAt(repo, held, 'output') ?? '', ends: textAt(repo, held, 'ends') ?? '',
  };
};

/** The home repo's branches by pattern deleted, those `isDue` by their names; the names of the ones that went. */
const deleteAt = async (repo, url, patterns, isDue = () => true) => {
  const due = [...(await branchesAt(repo, url, patterns)).keys()].filter(isDue);
  if (due.length > 0) await gitNet(repo, ['push', '-q', url, ...due.map((branch) => `:${HEADS}${branch}`)]);
  return due;
};

/**
 * A run's end: its branches gone from the home repo, the sent one and each part's, then its scratch repo from this computer.
 * @param {object} parcel pack's answer
 * @returns {Promise<void>}
 * @throws {Refused} why a branch may be left, which the daily cleanup deletes; the scratch repo is gone all the same
 */
const drop = async ({ repo, url, name }) => {
  try {
    await deleteAt(repo, url, branchesOf(name));
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
};

/**
 * The daily cleanup's step (lib/leftovers.js): the branches killed runs left on the home repo, by the time in their names.
 * A computer that starts no sessions sends none, so it asks nothing; a home repo that does not answer is one line, and asked again tomorrow.
 * @param {number} now `Date.now()`'s
 * @param {function(string): void} say one line of the cleanup's log
 * @returns {Promise<void>}
 */
const sweepBranches = async (now, say) => {
  const home = slug();
  if (!home || await providerOf(cloudSettings(null).provider).fault() !== null) return;
  const isLeft = (branch) => runOfBranch(branch).run < newRun(now - LEFT_MS);
  try {
    const gone = await withScratch((dir) => deleteAt(newRepo(dir), remoteUrl(home), branchesOf('*'), isLeft));
    for (const branch of gone) say(`removed the branch ${branch} of ${home} (its test run is over)`);
  } catch (err) {
    if (!isFromOutside(err)) throw err;
    say(`the branches of cloud test runs on ${home} are left for another day: ${err.message}`);
  }
};

module.exports = {
  pack, push, partsThere, readResult, drop, sweepBranches,
};
