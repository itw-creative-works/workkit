#!/usr/bin/env node
/**
 * workflow/cloud/session.js: the one program a cloud's machine runs for a part of
 * a test run (docs/tests.md § A run in the cloud). It stands in the sent branch,
 * checked out with `code/`, `kit/` (this kit), `run.json` and the repos the code
 * needs under `beside/`, tests `code/` by the steps of the kit's own ci.yml, and pushes what came of it to the
 * part's branch: `result.json`, `output` and `ends`. The provider (provider.js)
 * starts it, waits for its end and holds its time limit.
 * Usage: node session.js <run> <index>/<of>
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('../lib/run');
const { gitAnswer, gitIn, makeCommit } = require('../lib/git');
const { treeId } = require('../lib/tree-hash');
const { withScratch } = require('../lib/scratch');
const { pause } = require('../lib/pause');
const { readIfThere } = require('../lib/read');
const { sayAs, endOf, errLine } = require('../lib/say');
const { RUN_ID, sentBranch, partBranch } = require('./names');
const {
  stepsOf, gitSetupOf, envAfter, ordinaryUser, handTo, emptyFile, nodeBin, stepEnv,
} = require('./machine');
const { begin } = require('../../packages/core/test/lib/done-suites.js');

const KIT = path.join(__dirname, '..', '..');
const SENT = path.dirname(KIT);

// The steps of ci.yml that are no plain step here: the repo's own hooks, by the start of its line, and the install.
const HOOKS_STEP = 'ci-hooks.js ';
const INSTALL_STEP = 'ci-install.js';
// The line that program says after a command of theirs that failed; the one ahead of a command has its place in the row.
const FAILED_HOOK = /^hooks: (?:before|after)\w+ (?!\[\d+\/\d+\] )/;

const USAGE = 'usage: session.js <run> <index>/<of>';

// A result lost to one bad moment of the network would cost the whole part again.
const PUSH_TRIES = 3;
const PUSH_WAIT_MS = 5000;

const say = sayAs('cloud session');

/** git in a folder, a failure naming its verb. */
const git = (root, args, options = {}) => gitAnswer(gitIn(root, args, { encoding: 'utf8', ...options }),
  (cause) => new Error(`git ${args.find((arg) => /^[a-z]/.test(arg) && !arg.includes('='))}: ${cause}`));

/** One commit pushed to the part's branch, tried again when the push fails. */
const push = (commit, branch) => {
  for (let tried = 1; ; tried += 1) {
    try {
      git(SENT, ['push', '-q', 'origin', `${commit}:refs/heads/${branch}`]);
      return;
    } catch (err) {
      if (tried === PUSH_TRIES) throw err;
      pause(PUSH_WAIT_MS);
    }
  }
};

/** Whether the run still waits: its sent branch is in the home repo, or that cannot be asked. One that is over is said. */
const isAwaited = (run) => {
  const asked = gitIn(SENT, ['ls-remote', '--exit-code', 'origin', `refs/heads/${sentBranch(run)}`], { stdio: 'ignore' });
  if (asked.status !== 2) return true;
  say(`${sentBranch(run)} is gone, so nothing is pushed`);
  return false;
};

/**
 * One of the sent repos as a repo of its own at its place in the user's work folder: one
 * commit on main, and the plain GitHub address as its origin, where the run named one.
 * @param {string} held its folder in the sent branch
 * @param {{at: string, slug: string}} place
 * @param {string} home
 * @returns {string} its root
 */
const codeRepo = (held, { at, slug }, home) => {
  const root = path.join(home, 'work', at);
  const env = { ...process.env, HOME: home };
  fs.mkdirSync(root, { recursive: true });
  // HEAD on a branch with no commit takes a push to main, which a checked out main refuses.
  git(root, ['init', '-q', '-b', 'start'], { env });
  git(SENT, ['push', '-q', root, `${makeCommit(git, SENT, `HEAD:${held}`, 'the code under test')}:refs/heads/main`]);
  git(root, ['checkout', '-q', 'main'], { env });
  if (slug) git(root, ['remote', 'add', 'origin', `https://github.com/${slug}.git`], { env });
  return root;
};

/** One step's kit script run to its end on this Node as the user, everything it prints in the file `output`. */
const runStep = (step, { root, env, user, output }, more = []) => {
  const [script, ...words] = step.split(' ');
  for (const file of [env.GITHUB_ENV, env.GITHUB_PATH]) emptyFile(user, file);
  // Appended to, so a program that opens /dev/stderr anew and cuts the file off leaves no hole in it.
  const fd = fs.openSync(emptyFile(user, output), 'a');
  try {
    return spawnSync(process.execPath, [path.join(KIT, '.github', 'scripts', script), ...words, ...more], {
      cwd: root, env, uid: user.uid, gid: user.gid, stdio: ['ignore', fd, fd],
    });
  } finally {
    fs.closeSync(fd);
  }
};

/** Every link a package is reached by as the computer that sent it has it, made where the install put npm's own copy or nothing. */
const linkPackages = (work, links, user) => {
  for (const { from, to } of links) {
    const [at, target] = [from, to].map((rel) => path.join(work, rel));
    if (fs.existsSync(at) && fs.realpathSync(at) === fs.realpathSync(target)) continue;
    fs.rmSync(at, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.symlinkSync(target, at);
    if (user.uid !== undefined) fs.lchownSync(at, user.uid, user.gid);
  }
};

/** What the first of a repo's own hooks that failed said last. */
const lastSaid = (output) => {
  const lines = (readIfThere(output) ?? '').split('\n').filter((line) => line.trim() !== '');
  const last = lines[lines.findIndex((line) => FAILED_HOOK.test(line)) - 1] ?? 'hooks: ';
  return last.startsWith('hooks: ') ? 'it said nothing' : last;
};

/**
 * The steps of ci.yml in turn, each in the environment the one before it left, and the last, the tests, with what they alone get.
 * The repos beside the code are installed ahead of it. A hook's command that fails ends nothing, since it may bring what only
 * CI lacks: a test that needed it is red or skipped here, so it runs where the run came from.
 * @returns {{code: number, notes: string[]}} the tests' code, a red run being a result, and a line per hook event that failed
 * @throws {Error} an install that failed, or tests that did not end by themselves
 */
const runSteps = (steps, {
  env, testWords, testEnv, beside, links, work, ...where
}) => {
  const notes = [];
  let now = env;
  for (const step of steps.slice(0, -1)) {
    const isHooks = step.startsWith(HOOKS_STEP);
    const isInstall = step === INSTALL_STEP;
    for (const { at, root } of isInstall ? beside : []) {
      const res = runStep(step, { ...where, root, env: now });
      if (res.status !== 0) throw new Error(`${step} in ${at} ${endOf(res)}`);
    }
    const res = runStep(step, { ...where, env: now }, isHooks ? ['--go-on'] : []);
    if (res.status !== 0 && !isHooks) throw new Error(`${step} ${endOf(res)}`);
    if (res.status !== 0) notes.push(`${step} ${endOf(res)}, and the tests ran all the same: ${lastSaid(where.output)}`);
    if (isInstall) linkPackages(work, links, where.user);
    now = envAfter(now, fs.readFileSync(env.GITHUB_ENV, 'utf8'), fs.readFileSync(env.GITHUB_PATH, 'utf8'));
  }
  const res = runStep(steps.at(-1), { ...where, env: { ...now, ...testEnv } }, testWords);
  if (res.status === null) throw new Error(`${steps.at(-1)} ${endOf(res)}`);
  return { code: res.status, notes };
};

/**
 * One part tested from the sent branch to its result. Whatever fails before or in a step is the result's fault.
 * @param {{index: number, of: number}} part
 * @param {string} scratch a folder of this process's own
 * @returns {{'result.json': string, output: string, ends: string}} the files of the result:
 *   `{ tree, code, fault }`, what the tests printed or the step that failed, and the runner's file
 */
const testPart = (part, scratch) => {
  const result = { tree: null, code: 1, fault: null };
  const output = path.join(scratch, 'output');
  // What failed before the tests, told where one of them is red.
  let notes = [];
  let ends = path.join(scratch, 'ends');
  try {
    const {
      id, times, slug, at, folder, args, node, beside, links,
    } = JSON.parse(fs.readFileSync(path.join(SENT, 'run.json'), 'utf8'));
    const ci = fs.readFileSync(path.join(KIT, '.github', 'workflows', 'ci.yml'), 'utf8');
    const user = ordinaryUser(scratch);
    const root = codeRepo('code', { at, slug }, user.home);
    result.tree = treeId(root, folder);
    if (result.tree === null) throw new Error('git could not take the tree of the code');
    const others = beside.map((place, i) => ({ at: place.at, root: codeRepo(`beside/${i}`, place, user.home) }));
    const work = path.join(user.home, 'work');
    const temp = path.join(work, '_temp');
    fs.mkdirSync(temp);
    const files = { GITHUB_ENV: path.join(temp, 'github-env'), GITHUB_PATH: path.join(temp, 'github-path') };
    const env = { ...stepEnv(user, node, nodeBin(node, user.home), temp), ...files };
    const set = spawnSync('bash', ['-c', gitSetupOf(ci)], { cwd: root, env, encoding: 'utf8' });
    if (set.status !== 0) throw new Error(`git could not be set up: ${errLine(set)}`);
    ends = path.join(temp, 'ends');
    begin(ends, {
      tree: result.tree, seal: null, id, root, part: { ...part, times },
    });
    handTo(user);
    ({ code: result.code, notes } = runSteps(stepsOf(ci), {
      root, env, user, output, work, beside: others, links, testWords: [folder, '--', ...args], testEnv: { WORKKIT_TEST_DONE: ends },
    }));
  } catch (err) {
    result.fault = err.message;
  }
  const told = result.code === 0 ? '' : notes.map((note) => `cloud session: ${note}\n`).join('');
  return { 'result.json': `${JSON.stringify(result)}\n`, output: `${told}${readIfThere(output) ?? ''}`, ends: readIfThere(ends) ?? '' };
};

/** The part the two words name, null for a run or a part of another shape. */
const partOf = (run, words) => {
  const [, index, of] = /^([1-9]\d*)\/([1-9]\d*)$/.exec(words ?? '') ?? [];
  return RUN_ID.test(run ?? '') && index && Number(index) <= Number(of) ? { index: Number(index), of: Number(of) } : null;
};

/**
 * The part from its first push to its last.
 * @param {string} run
 * @param {string} words
 * @returns {number} 0 once its result is pushed, or nobody waits for it any more; 1 for words of another shape
 */
const session = (run, words) => {
  const part = partOf(run, words);
  if (part === null) {
    say(USAGE);
    return 1;
  }
  const branch = partBranch(run, part.index);
  const started = makeCommit(git, SENT, { started: '' }, `test run ${run}: part ${words} started`);
  push(started, branch);
  const files = withScratch((scratch) => testPart(part, scratch), 'workkit-cloud.', (err) => { throw err; });
  if (isAwaited(run)) push(makeCommit(git, SENT, files, `test run ${run}: part ${words}`, started), branch);
  return 0;
};

const main = ([run, words]) => {
  try {
    return session(run, words);
  } catch (err) {
    say(err.message);
    return 1;
  }
};

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
