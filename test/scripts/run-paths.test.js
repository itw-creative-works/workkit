// Tests for workflow/lib/run-paths.js, the Node home of a run's log and lock: runPaths for the
// suite, the supervised run, the CI watch and a narrowed run's slot, each log in the log folder
// when git ignores it there and under the machine's markers otherwise, and the words that name each
// run on the list of what keeps the computer awake; runsWhere, the runs whose lock passes a check;
// testSlots, the slots whose lock folder stands; clearSlot (lib/saved-runs.js), one slot's log and
// record removed and another's kept.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp,
} = require('../lib/harness');
const { homeEnv, samePath } = require('../lib/platform');
const { mkRepo } = require('../lib/git-repo');
const { repoMarkerPath } = require('../lib/suite-record');

// A scratch home and machine folder for this process, set before run-paths.js loads, so
// the markers and git's ignore rules are this suite's own, never the machine's.
const HOME = mkTmp('run-paths-home-');
const USER_DIR = path.join(HOME, '.workkit');
Object.assign(process.env, homeEnv(HOME, { WORKKIT_USER_DIR: USER_DIR }));
delete process.env.XDG_CONFIG_HOME;

const { runPaths, runsWhere, testSlots } = require('../../workflow/lib/run-paths');
const { clearSlot } = require('../../workflow/lib/saved-runs');

/** A committed repo, `.workkit/` ignored when <ignored>; its root as git prints it, and its folder. */
const repoOf = (ignored) => {
  const r = mkRepo('run-paths-', { 'app.js': '', ...(ignored ? { '.gitignore': '.workkit/*\n' } : {}) }, undefined, { optIn: false });
  return { root: r.git('rev-parse', '--show-toplevel').trim(), repo: r.repo };
};

/** <repo>'s marker <name> under the scratch machine folder, <suffix> after its key. */
const marker = (repo, name, suffix = '') => `${repoMarkerPath(USER_DIR, name, repo)}${suffix}`;

/** Asserts runPaths' answer, awaited, against <wanted> `{ log, lock }`, a path in either spelling. */
const answers = async (asked, wanted, what) => {
  const got = await asked;
  for (const key of ['log', 'lock']) {
    assert.strictEqual(samePath(got[key], wanted[key], process.platform), true, `${what} ${key}: wanted ${wanted[key]}, got ${got[key]}`);
  }
};

const SLOT = 123;

describe('runPaths', () => {
  test('a repo whose log folder git ignores: each log in it, each lock under the machine\'s markers, a slot\'s both ending .<pid>', async () => {
    const { root, repo } = repoOf(true);
    const logs = path.join(root, '.workkit', 'logs');
    await answers(runPaths(root, 'suite'), { log: path.join(logs, 'suite.log'), lock: marker(repo, 'claude-suite-lock') }, 'suite');
    await answers(runPaths(root, 'run'), { log: path.join(logs, 'run.log'), lock: marker(repo, 'claude-run-lock') }, 'run');
    await answers(runPaths(root, 'ci'), { log: path.join(logs, 'ci.log'), lock: marker(repo, 'claude-ci-watch-lock') }, 'ci');
    await answers(runPaths(root, 'test', SLOT), { log: path.join(logs, `test.log.${SLOT}`), lock: marker(repo, 'claude-test-lock', `.${SLOT}`) }, 'test');
  });

  test('a repo whose log folder git does not ignore: each log under the machine\'s markers, so no log is in the tree', async () => {
    const { root, repo } = repoOf(false);
    await answers(runPaths(root, 'suite'), { log: marker(repo, 'claude-suite.log'), lock: marker(repo, 'claude-suite-lock') }, 'suite');
    await answers(runPaths(root, 'run'), { log: marker(repo, 'claude-run.log'), lock: marker(repo, 'claude-run-lock') }, 'run');
    await answers(runPaths(root, 'ci'), { log: marker(repo, 'claude-ci.log'), lock: marker(repo, 'claude-ci-watch-lock') }, 'ci');
    await answers(runPaths(root, 'test', SLOT), { log: marker(repo, 'claude-test.log', `.${SLOT}`), lock: marker(repo, 'claude-test-lock', `.${SLOT}`) }, 'test');
  });

  test('what each run is called on the list of what keeps the computer awake: its kind and its repo\'s folder, a narrowed test run as the suite is', async () => {
    const { root, repo } = repoOf(true);
    const named = await Promise.all([['suite'], ['test', SLOT], ['run'], ['ci'], ['ship']].map(async (asked) => (await runPaths(root, ...asked)).what));
    const wanted = ['Test run', 'Test run', 'Supervised run', 'CI watch', 'Ship'].map((kind) => `${kind} in ${path.basename(repo)}`);
    assert.deepStrictEqual(named, wanted);
  });
});

describe('runsWhere', () => {
  test('names each run whose lock the check accepts, as workkit watch takes them: suite, then run, then a narrowed run\'s pid', async () => {
    const { root, repo } = repoOf(true);
    for (const pid of [111, 222]) fs.mkdirSync(marker(repo, 'claude-test-lock', `.${pid}`), { recursive: true });
    const [suite, supervised] = ['claude-suite-lock', 'claude-run-lock'].map((name) => marker(repo, name));
    const slot = marker(repo, 'claude-test-lock', '.222');
    // A check answers as runLive does: the pid of the run a lock holds, else null.
    const accepting = (...locks) => (lock) => (locks.some((wanted) => samePath(lock, wanted, process.platform)) ? process.pid : null);
    const named = async (check) => (await runsWhere(root, check)).map(String);
    assert.deepStrictEqual(await named(accepting(slot, supervised, suite)), ['suite', 'run', '222'], 'the three whose locks pass, in that order');
    assert.deepStrictEqual(await named(accepting(supervised)), ['run'], 'the supervised run alone');
    assert.deepStrictEqual(await named(accepting()), [], 'none passing');
  });
});

describe('testSlots and clearSlot', () => {
  test('testSlots: the pid of each slot whose lock folder stands, live or not, never a record alone or another repo\'s slot', async () => {
    const { root, repo } = repoOf(true);
    const other = repoOf(true);
    for (const pid of [111, 222]) fs.mkdirSync(marker(repo, 'claude-test-lock', `.${pid}`), { recursive: true });
    fs.writeFileSync(marker(repo, 'claude-test-lock', '.333.done'), '333 0\n');
    fs.mkdirSync(marker(other.repo, 'claude-test-lock', '.444'), { recursive: true });
    const slots = (await testSlots(root)).map(String).sort();
    assert.deepStrictEqual(slots, ['111', '222'], 'the two slots whose lock folder stands');
  });

  test('clearSlot: the slot\'s log and the record beside its lock removed, another slot\'s log and record kept', async () => {
    const { root, repo } = repoOf(true);
    const slotOf = (pid) => ({ log: path.join(repo, '.workkit', 'logs', `test.log.${pid}`), record: marker(repo, 'claude-test-lock', `.${pid}.done`) });
    const [cleared, kept] = [slotOf(111), slotOf(222)];
    for (const { log, record } of [cleared, kept]) {
      for (const file of [log, record]) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, 'x\n');
      }
    }
    await clearSlot(root, 111, (line) => assert.fail(`no start record, so nothing to save, got: ${line}`));
    assert.strictEqual(fs.existsSync(cleared.log) || fs.existsSync(cleared.record), false, `the slot's log and record are gone: ${cleared.log}, ${cleared.record}`);
    assert.strictEqual(fs.existsSync(kept.log) && fs.existsSync(kept.record), true, `the other slot's log and record are kept: ${kept.log}, ${kept.record}`);
  });
});
