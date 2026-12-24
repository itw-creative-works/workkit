// workflow/ship/commit.js: the ship's commit, a library of the ship program
// (ship.js): what the commit holds (every change but the ship's own state, or
// the --add paths with a pending checks caller), the proof the commit gate reads
// (the root `npm test` on a whole tree, `workkit prove` on a subset), and
// `git commit -F -`, git's own hooks judging it as any commit.
// Usage: const { pendingPaths, pendingChanges, scopeWhole, scopeFiles, stageFiles, proveStaged, gitCommit } = require('./commit');

const path = require('path');
const { spawnSync } = require('../lib/run');
const {
  headSha, gitIn, ignored, statusEntries,
} = require('../lib/git');
const { ioIn } = require('../lib/io');
const { endOf } = require('../lib/say');
const { withStdinFile } = require('../lib/stdin');
const { readJsonOrNull } = require('../lib/read');
const { indexTreeId } = require('../lib/tree-hash');
const { suiteHolds } = require('../lib/records');
const { CALLER, callerPending } = require('./caller');
const { PROGRESS } = require('./progress');
const { STAGED_LIST } = require('../../hooks/mods/commit-gate.js');
const { generatedOf } = require('../../hooks/mods/generated.js');
const { hasTestScript } = require('../../hooks/mods/suite.js');
const { STATE_DIR } = require('../../hooks/mods/settings.js');
const { WORKING_READS, UNBORN_READS } = require('../../hooks/mods/proof-guard.js');

const PROVE = path.join(__dirname, '..', 'prove.js');

/**
 * The pathspec keeping the ship's own state out of the commit: none where git
 * ignores it already, since git refuses a pathspec that names an ignored path, an exclusion too.
 */
const stateAside = (root) => (ignored(root, PROGRESS) ? [] : [`:(exclude)${STATE_DIR}`]);

/** The pathspec the commit takes: the --add paths and a pending caller, else the whole tree, never the state. */
const scopeOf = (root, add) => {
  if (add.length === 0) return ['.', ...stateAside(root)];
  return [...add, ...(callerPending(root) ? [CALLER] : []), ...stateAside(root)];
};

/** The paths a git list prints, one per NUL. */
const listed = (res) => (res.status === 0 ? res.stdout.split('\0').filter(Boolean) : null);

/**
 * The changes under <pathspec>, staged or not, and the untracked files git does not ignore.
 * @throws {Error} when git status fails, which a repo git already read never should
 */
const changesIn = (root, pathspec) => {
  const res = gitIn(root, ['status', '--porcelain', '-z', '--untracked-files=all', '--', ...pathspec], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  const paths = listed(res);
  if (paths === null) throw new Error(`git status ${endOf(res)}: ${(res.stderr || '').trim()}`);
  return paths;
};

/**
 * The paths the scope holds to commit: each change, staged or not, and each untracked file git does not ignore.
 * A rename's or copy's source is no path of its own (statusEntries).
 * @param {string} root - the repo root
 * @param {string[]} add - the --add paths, none for the whole tree
 * @returns {string[]}
 */
const pendingPaths = (root, add) => statusEntries(changesIn(root, scopeOf(root, add))).map((entry) => entry.path);

/**
 * Whether the scope holds anything to commit (pendingPaths).
 * @param {string} root - the repo root
 * @param {string[]} add - the --add paths, none for the whole tree
 * @returns {boolean}
 */
const pendingChanges = (root, add) => pendingPaths(root, add).length > 0;

/**
 * Whether the scope staged leaves the index equal to the disk, untracked files
 * included, the ship's state aside: no change lies outside it. Then the root
 * `npm test` proves the commit, else `workkit prove` on the staged subset.
 * @param {string} root - the repo root
 * @param {string[]} add - the --add paths, none for the whole tree
 * @returns {boolean}
 */
const scopeWhole = (root, add) => add.length === 0
  || changesIn(root, ['.', ...stateAside(root)]).length === changesIn(root, scopeOf(root, add)).length;

/**
 * The paths the commit will carry once its scope is staged: what the index holds
 * now, since the commit takes no pathspec, and the working diff under the scope
 * (WORKING_READS, UNBORN_READS before the first commit).
 * @param {string} root - the repo root
 * @param {string[]} add - the --add paths, none for the whole tree
 * @returns {string[]}
 * @throws {Error} when git cannot list them, which a repo git already read never should
 */
const scopeFiles = (root, add) => {
  const scope = scopeOf(root, add);
  const reads = (headSha(root) === null ? UNBORN_READS : WORKING_READS).map((argv) => [...argv, '--', ...scope]);
  return [...new Set([STAGED_LIST, ...reads].flatMap((argv) => {
    const res = gitIn(root, argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const paths = listed(res);
    if (paths === null) throw new Error(`git ${argv.join(' ')} ${endOf(res)}: ${(res.stderr || '').trim()}`);
    return paths;
  }))];
};

/**
 * The scope staged, `git add -A` over it.
 * @returns {string|null} null, or the line saying why nothing was staged
 */
const stageFiles = (root, add) => {
  const res = gitIn(root, ['add', '-A', '--', ...scopeOf(root, add)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return res.status === 0 ? null : `git add ${endOf(res)}: ${(res.stderr || '').trim()}`;
};

/**
 * Whether the index stages a path the commit gate counts as code, by the gate's own list
 * (STAGED_LIST) and its read of the staged marks (generatedOf); a list or marks git cannot read are
 * code. The read's git takes this process's own variables, as gitIn's does, so both answer from one index.
 */
const stagesCode = async (root) => {
  const staged = listed(gitIn(root, STAGED_LIST, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  if (staged === null) return true;
  const { docs } = await generatedOf(ioIn(process.env), root, staged, { cached: true });
  return docs.length < staged.length;
};

/**
 * The proof the commit gate reads for the staged tree: none for a repo with no
 * root test script, a commit with no code or a tree already proved; else the
 * root `npm test` when the index equals the disk (scopeWhole, preflight's), `workkit prove` when it holds a subset.
 * @param {string} root - the repo root
 * @param {boolean} whole - whether the index equals the disk
 * @param {function(string): void} say - the ship's line
 * @returns {Promise<number>} 0 proved, 1 the run failed, said
 */
const proveStaged = async (root, whole, say) => {
  if (!hasTestScript(readJsonOrNull(path.join(root, 'package.json'))) || !(await stagesCode(root))) return 0;
  const tree = indexTreeId(root);
  if (tree && await suiteHolds(root, tree)) return 0;
  const [what, argv] = whole ? ['npm test', ['npm', ['test']]] : ['workkit prove', [process.execPath, [PROVE]]];
  const res = spawnSync(argv[0], argv[1], { cwd: root, stdio: 'inherit' });
  if (res.status === 0) return 0;
  say(`${what} ${endOf(res)}, so nothing was committed`);
  return 1;
};

/**
 * What is staged committed with the message read whole from stdin (`git commit -F -`).
 * @param {string} root - the repo root
 * @param {string} message - the commit message
 * @param {function(string): void} say - the ship's line
 * @returns {string|null} the new commit's sha, or null with why said
 */
const gitCommit = (root, message, say) => {
  const res = withStdinFile(message, (fd) => gitIn(root, ['commit', '-F', '-'], { stdio: [fd, 'inherit', 'inherit'] }));
  if (res.status !== 0) {
    say(`git commit ${endOf(res)}, so nothing was committed`);
    return null;
  }
  return headSha(root);
};

module.exports = {
  pendingPaths, pendingChanges, scopeWhole, scopeFiles, stageFiles, proveStaged, gitCommit,
};
