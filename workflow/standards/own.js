/**
 * workflow/standards/own.js: where workkit sets itself up with `autoEnable` on:
 * what the plain heal makes of a repo that has not answered, what its setup
 * waits for, the plain folder that becomes a repo first, and whether a heal no
 * person asked for may write to GitHub. The rule, in plain words:
 * docs/project-state.md § The model; when it runs: docs/hooks.md § workflow:standards.
 * Usage: const { setUpAnswer, waitIn, isPlainFolder, initFolder, isOn, goingIn, writesGitHub } = require('./own');
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { repoFlag, settingsOptedIn } = require('../../hooks/mods/gate.js');
const { GH_MISSING, GH_TIMEOUT_MS, GH_UNPARSED, readWhy } = require('../../hooks/mods/gh.js');
const { rosterFile } = require('../../hooks/mods/log.js');
const { enabledRoots } = require('../../hooks/mods/optin.js');
const { autoEnableOn, parseJson, repoSettingsFile } = require('../../hooks/mods/settings.js');
const { gitIn, gitLine, githubRepo, hasOrigin, repoRoot } = require('../lib/git');
const { isDir, isFile } = require('../lib/lock');
const { machineHome } = require('../lib/machine-home');
const { nativePath } = require('../lib/platform');
const { entriesIn, namesIn, present, readOrNull } = require('../lib/read');
const { ghMayFindRepo } = require('../lib/repo');
const { runLive } = require('../lib/run-lock');
const { runsWhere } = require('../lib/run-paths');
const { settingsAt } = require('../lib/settings');
const { relIn } = require('../lib/tree-copy');
const { skip, warn } = require('../lib/voice');
const { ghSaid, runGh } = require('../public/lib');
const { userDir: machineDir, WORKKIT_DIR } = require('../user-dir');
const { flag } = require('./flag');
const { ghReadiness, repoBound, repoRead } = require('./labels');
const { REPO_SETTINGS } = require('./state');

// What a repo's .git folder holds while something is going in it, the first there the answer.
// `sequencer` alone is a run of cherry-picks (or reverts) between two of its commits.
const GOING = [
  ['index.lock', 'a git command'],
  ['MERGE_HEAD', 'a merge'],
  ['rebase-merge', 'a rebase'],
  ['rebase-apply', 'a rebase'],
  ['REVERT_HEAD', 'a revert'],
  ['CHERRY_PICK_HEAD', 'a cherry-pick'],
  ['sequencer', 'a cherry-pick'],
  ['BISECT_LOG', 'a bisect'],
];

// The home's own folders, which hold work and are never one piece of it, in the home or in a OneDrive folder of it
// (`OneDrive`, `OneDrive - <company>`).
const SHELVES = ['Desktop', 'Documents', 'Downloads', 'Movies', 'Music', 'Pictures', 'Public', 'Videos'];
const ONEDRIVE = /^OneDrive( - .+)?$/;

// The folders version control tools keep in a working copy.
const COPIES = ['.git', '.hg', '.svn', '.jj'];

// How many levels down a plain folder is looked through for a repo.
const LOOK_LEVELS = 4;

/**
 * Whether `autoEnable` is on for this machine.
 * @param {string} userDir the machine folder
 * @returns {boolean}
 */
const isOn = (userDir) => autoEnableOn(settingsAt(null, path.join(userDir, 'settings.json')));

/** A path as the disk spells it, links resolved and the letter case its own; null when nothing is there. */
const realOf = (p) => {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return null;
  }
};

/** Whether <at> is <dir> or sits in it, each as realOf spells it; no <dir> holds nothing. */
const isIn = (dir, at) => dir !== null && (dir === at || relIn(dir, at) !== null);

/** Whether a folder's `.workkit/` is the machine's own, there yet or not. */
const isMachines = (at, userDir) => {
  const [here, machine] = [path.join(at, WORKKIT_DIR), userDir].map((dir) => realOf(dir) ?? path.resolve(dir));
  return here === machine;
};

/**
 * Whether a place is one workkit never sets itself up in, as realOf spells it: a
 * temp folder, `~/Library`, below a hidden folder (those above the home left
 * out), the home folder or one holding it, one whose `.workkit/` is the machine's own.
 */
const isOffLimits = (at, userDir) => {
  const home = realOf(machineHome()) ?? machineHome();
  const never = [os.tmpdir(), path.join(home, 'Library'), ...(process.platform === 'darwin' ? ['/tmp'] : [])];
  return never.some((dir) => isIn(realOf(dir), at))
    || (relIn(home, at) ?? at).split(/[\\/]/).slice(0, -1).some((part) => part.startsWith('.'))
    || isIn(at, home)
    || isMachines(at, userDir);
};

/** The newest commit of any branch or tag that touched the settings file, '' for none; null when git cannot say. */
const settingsCommit = (root) => gitLine(root, ['log', '--all', '--full-history', '-1', '--format=%H', '--', REPO_SETTINGS]);

/**
 * What this machine alone says of a repo that has not answered: the switch is on,
 * it is no linked worktree or submodule (its `.git` a file), not off limits, not
 * inside another repo's folder, and was never set up before.
 */
const isCandidate = ({ root, userDir }) => isOn(userDir) && isDir(path.join(root, '.git'))
  && !isOffLimits(realOf(root), userDir) && repoRoot(path.dirname(root)) === null && settingsCommit(root) === '';

// GitHub's own 404 (nothing there, or nothing it shows him), and gh's words in a folder none of whose remotes is on a
// host it knows, which it alone can say of an ssh one.
const NOT_SHOWN = ['HTTP 404', 'none of the git remotes configured for this repository'];

/** Whether a gh run was refused because GitHub shows him nothing there, which is an answer. */
const isNotShown = (res) => NOT_SHOWN.some((words) => `${res.stdout ?? ''}${res.stderr ?? ''}`.includes(words));

/**
 * The settings file on the default branch of <slug>: `text`, null when GitHub's
 * own 404 says it is not there; `why` gh's cause when it gave no answer, else ''.
 */
const settingsAtGitHub = (root, slug) => {
  const file = runGh(['api', `repos/${slug}/contents/${REPO_SETTINGS}`], { cwd: root, timeoutMs: GH_TIMEOUT_MS });
  if (!file.ok) return { text: null, why: isNotShown(file) ? '' : ghSaid(file) };
  const content = parseJson(file.stdout)?.content;
  return typeof content === 'string' ? { text: Buffer.from(content, 'base64').toString('utf8'), why: '' } : { text: null, why: GH_UNPARSED };
};

/**
 * Whether a repo is not another person's. One with no remote never is. Else the
 * repo gh picks there: he is an admin of it, it is no fork and not archived, and
 * its default branch holds no settings file, which his next pull would bring. No answer is a no.
 */
const isHis = (run) => {
  const { root } = run;
  if (gitLine(root, ['remote']) === '') return true;
  // repoRead asks nothing in a repo with no origin, whose heal writes nothing at GitHub.
  const repo = hasOrigin(root) ? repoRead(run) : githubRepo(root, true, repoBound());
  if (!repo.name || repo.isAdmin !== true || repo.isFork !== false || repo.isArchived !== false) return false;
  const file = settingsAtGitHub(root, repo.name);
  return file.text === null && file.why === '';
};

/**
 * What is going in a repo that its setup waits for: a git command holding the
 * index, a merge, rebase, cherry-pick, revert or bisect not finished, or a test
 * run the kit holds a lock for.
 * @param {string} root the repo root, its `.git` a folder
 * @returns {Promise<string|null>} `a git command`, `a rebase`, `a test run`; null for nothing
 */
const goingIn = async (root) => {
  const held = GOING.find(([name]) => fs.existsSync(path.join(root, '.git', name)));
  if (held) return held[1];
  return (await runsWhere(root, runLive)).length > 0 ? 'a test run' : null;
};

const yoursOnce = (when) => `this repo is yours, and workkit sets itself up here once ${when}; there is nothing to run or ask.`;

/** The session-start line in place of the offer, for his repo while <going> (goingIn's answer) is going in it. */
const waitLine = (going) => yoursOnce(`${going} in it ends`);

// What a setup waits for in the repo: its first file, else what is going in it.
const waitOf = async (root) => {
  if (namesIn(root).every((name) => name === '.git')) return { why: 'it holds no file yet', line: yoursOnce('it holds a file') };
  const going = await goingIn(root);
  return going === null ? null : { why: `${going} is going in it`, line: waitLine(going) };
};

/**
 * The line `--announce` prints in place of the offer while a setup waits, in a
 * repo the whole rule lets through, so it never calls another person's repo his.
 * @param {{root: string, userDir: string}} run
 * @returns {Promise<string|null>} null where the offer stands
 */
const waitIn = async (run) => {
  const wait = isCandidate(run) ? await waitOf(run.root) : null;
  return wait !== null && isHis(run) ? wait.line : null;
};

/**
 * What the plain heal makes of a repo that has not answered. GitHub is asked
 * last, only once nothing on this machine holds the setup.
 * @param {{root: string, userDir: string}} run
 * @returns {Promise<{isLetIn: true}|{said: string, code: number}|null>} set it up; or
 *   write nothing, the line to warn and the exit code; or null, the offer
 */
const setUpAnswer = async (run) => {
  if (!isCandidate(run)) return null;
  const wait = await waitOf(run.root);
  if (wait !== null) return { said: `standards: ${run.root} waits to be set up: ${wait.why}`, code: 1 };
  return isHis(run) ? { isLetIn: true } : null;
};

/** Every folder from <at> up to the root of its disk, itself first. */
const upFrom = (at) => (path.dirname(at) === at ? [at] : [at, ...upFrom(path.dirname(at))]);

/** Whether a folder sits in a working copy: git says so (a bare repo too), or a folder of COPIES is at or above it. */
const isVersioned = (at) => gitLine(at, ['rev-parse', '--git-dir']) !== null
  || upFrom(at).some((dir) => COPIES.some((name) => present(path.join(dir, name))));

/** Whether a folder of <dir> holds a `.git`, down to <levels>, hidden folders and `node_modules` passed over; the first one found ends the look. */
const holdsGit = (dir, levels) => entriesIn(dir).some((entry) => {
  if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') return false;
  const at = path.join(dir, entry.name);
  return present(path.join(at, '.git')) || (levels > 1 && holdsGit(at, levels - 1));
});

/** Whether a folder holds a repo: one of this machine's roster at any depth, or one LOOK_LEVELS down at most. */
const holdsRepo = (at, userDir) => enabledRoots(parseJson(readOrNull(rosterFile(userDir)))).some((root) => relIn(at, root) !== null)
  || holdsGit(at, LOOK_LEVELS);

/** Whether a folder is one of the home's SHELVES, OneDrive's copy of one, or a OneDrive folder itself. */
const isShelf = (at) => {
  const home = machineHome();
  const drives = namesIn(home).filter((name) => ONEDRIVE.test(name)).map((name) => path.join(home, name));
  return [...drives, ...[home, ...drives].flatMap((dir) => SHELVES.map((name) => path.join(dir, name)))].some((dir) => realOf(dir) === at);
};

/** Whether a folder is the root of a disk: nothing above it, or another disk's folder. */
const isDiskRoot = (at) => path.dirname(at) === at || fs.statSync(at).dev !== fs.statSync(path.dirname(at)).dev;

/** Whether a folder's own settings file says no, or cannot be read to say. */
const saysNo = (at) => isFile(repoSettingsFile(at)) && ['false', 'unreadable'].includes(repoFlag(readOrNull(repoSettingsFile(at))));

/**
 * Whether a folder is a plain one, whose own settings file may hold a no: a
 * folder in no working copy, its `.workkit/` not the machine's own.
 * @param {string} folder
 * @param {string} userDir the machine folder
 * @returns {boolean}
 */
const isPlainFolder = (folder, userDir) => {
  const at = realOf(folder);
  return at !== null && isDir(at) && !isMachines(at, userDir) && !isVersioned(at);
};

/**
 * `git init` in the plain folder a chat started in, with `autoEnable` on. A folder
 * is left alone, and nothing said, when it holds nothing, is in a working copy or
 * holds a repo, is the root of a disk or one of the home's own (isShelf), is
 * hidden, off limits (isOffLimits), or its settings file says no.
 * @param {string} folder
 * @param {string} [userDir] the machine folder
 * @returns {boolean} whether it was made a repo
 * @throws {Error} git's own words when `git init` fails, or a folder's read error
 */
const initFolder = (folder, userDir = machineDir()) => {
  const at = realOf(folder);
  if (at === null || !isDir(at) || !isOn(userDir) || namesIn(at).length === 0) return false;
  if (path.basename(at).startsWith('.') || isOffLimits(at, userDir) || isDiskRoot(at) || isShelf(at)) return false;
  if (saysNo(at) || isVersioned(at) || holdsRepo(at, userDir)) return false;
  const made = gitIn(at, ['init', '-q'], { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] });
  if (made.status !== 0) throw new Error(`git init in ${nativePath(at)} failed: ${made.error?.message ?? made.stderr.trim()}`);
  return true;
};

/**
 * What GitHub says of a heal no person asked for, about the repo gh picks in the
 * folder, the one its writes land on: `takes` for one that is not archived and
 * that he is an admin of, or whose default branch says yes to workkit; `why` the
 * cause of no answer, else ''; a repo GitHub does not show him is a no. A yes there
 * is asked of a repo he is no admin of alone.
 */
const gitHubTakes = (run) => {
  const notReady = ghReadiness(run);
  if (notReady !== null) return { takes: false, why: [notReady.reason, notReady.said].filter(Boolean).join(': ') };
  const {
    name, isAdmin, isArchived, said,
  } = repoRead(run);
  if (said.status !== 0 && isNotShown(said)) return { takes: false, why: '' };
  if (!name || isAdmin === null || isArchived === null) {
    const timedOut = said.error?.code === 'ETIMEDOUT';
    return { takes: false, why: timedOut ? `no answer within ${repoBound()} ms` : readWhy({ ...said, ok: said.status === 0, text: said.stdout ?? '' }) };
  }
  if (isArchived || isAdmin) return { takes: !isArchived, why: '' };
  const { text, why } = settingsAtGitHub(run.root, name);
  return { takes: settingsOptedIn(text), why };
};

/**
 * Whether the heal runs its GitHub steps. One no person asked for (`run.isAuto`)
 * runs them, in a repo with an origin, only on a repo that takes them
 * (gitHubTakes), whatever `autoEnable` says; with no answer the run is flagged,
 * so the next session asks again, but for a machine with no gh, which is only told.
 * gh is asked nothing of a repo its remotes place elsewhere (ghMayFindRepo).
 * @param {{root: string, isAuto?: boolean, needsAttention: boolean}} run
 * @returns {boolean}
 */
const writesGitHub = (run) => {
  if (!run.isAuto || !hasOrigin(run.root)) return true;
  const isElsewhere = !ghMayFindRepo(run.root);
  if (!isElsewhere && ghReadiness(run)?.reason === GH_MISSING) {
    warn(`github: ${GH_MISSING}; the labels, the CI caller and branch protection are skipped`);
    return false;
  }
  const { takes, why } = isElsewhere ? { takes: false, why: '' } : gitHubTakes(run);
  if (why) flag(run, `github: ${why}; the labels, the CI caller and branch protection wait for the next session`);
  else if (!takes) skip('github: archived, or no repo of yours or of a team that uses workkit; nothing is written there');
  return takes;
};

module.exports = {
  setUpAnswer, waitIn, isPlainFolder, initFolder, isOn, goingIn, writesGitHub,
};
