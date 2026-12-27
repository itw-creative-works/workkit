// Tests for the workers every test run on the computer shares (packages/core/test/run.js and
// lib/share.js): how many each run gets, the file it keeps in the shared folder while it goes on,
// and WORKKIT_TEST_SHARE, which names that folder or is `off`. Each case has a folder of its own.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, SPAWN_TIMEOUT,
} = require('./lib/harness');
const { IS_WINDOWS, RUN_JS, jsPath, spawnSync } = require('./lib/platform');
const { marksOf } = require('./lib/run-lists');
const { CORE, skipWithoutNpm } = require('./lib/core-repo');
const { coreBin } = require('./lib/workkit-bin');
const {
  RUNNER, SUITE, MEET, meets, stamped, mkWorld, runWith,
} = require('./lib/runner-world');
const { partOf, RUNS_DIR } = require('../packages/core/test/lib/share');
const { cacheDirOf } = require('../hooks/mods/log.js');

// What a run's file holds when it wants nothing more and has every worker, so each other run has its one alone.
const NOTHING_OVER = '0 1000';

/**
 * A shared folder holding the file of one run, this process's own, NOTHING_OVER in it, last touched
 * `minutes` from now: an hour ahead unless given, so it is never old before a slow case ends.
 */
const crowded = (minutes = 60) => {
  const share = mkTmp('runner-share-');
  const file = path.join(share, String(process.pid));
  fs.writeFileSync(file, NOTHING_OVER);
  const touched = (Date.now() / 1000) + (minutes * 60);
  fs.utimesSync(file, touched, touched);
  return share;
};

/** The env under which the runner sees a computer of `n` processors, so the runs share one less, whatever this one has. */
const processors = (n) => {
  const preload = path.join(mkTmp('runner-share-cpu-'), 'cpu.js');
  fs.writeFileSync(preload, `require('os').availableParallelism = () => ${n};\n`);
  return { NODE_OPTIONS: `--require ${jsPath(preload)}` };
};

// Two suites that each wait for the other, so they pass only side by side, and the check that they did.
const MEETING = { 'test/a.test.js': meets('a', 'b'), 'test/b.test.js': meets('b', 'a') };
const assertMet = ({ code, output }, label) => {
  assert.strictEqual(code, 0, `${label}: exit 0, got: ${output}`);
  assert.deepStrictEqual(marksOf(output), ['✓ a meets b', '✓ b meets a'], `${label}: both met, got: ${output}`);
};

describe('share.js: partOf', () => {
  // Every run of a row reads the others' files for itself, so each part is worked out from that run's own side.
  const partsOf = (wants) => {
    const runs = wants.map((want, i) => ({ id: i + 1, want, least: 1 }));
    return runs.map((mine) => partOf(mine, runs.filter((run) => run !== mine), 9));
  };

  test('of 9 workers the smallest want is met first and the rest is split evenly, each run has one at least, and up to nine runs never get more than 9 together', () => {
    for (const [wants, parts] of [
      [[9], [9]],
      [[1, 9], [1, 8]],
      [[9, 1], [8, 1]],
      [[9, 9], [4, 5]],
      [[1, 2, 9, 9], [1, 2, 3, 3]],
      [Array(12).fill(9), Array(12).fill(1)],
    ]) assert.deepStrictEqual(partsOf(wants), parts, `the parts of the wants ${wants}`);
    for (let count = 1; count <= 9; count += 1) {
      const parts = partsOf(Array(count).fill(9));
      assert.ok(parts.reduce((sum, part) => sum + part, 0) <= 9, `${count} runs share 9, got: ${parts}`);
    }
  });
});

describe('share.js: joinShare', () => {
  test('with no folder named, the runs meet in the kit\'s cache folder in the account\'s home', () => {
    assert.strictEqual(RUNS_DIR, path.normalize(`${cacheDirOf({ HOME: os.userInfo().homedir })}/test-runs`));
  });

  test('a package\'s run that can use no worker more: its file says 0 0, two numbers every other run reads', () => {
    const share = mkTmp('runner-share-');
    const script = `import { joinShare } from ${JSON.stringify(pathToFileURL(path.join(CORE, 'test', 'lib', 'share.js')).href)};
      joinShare(9).want(0);
      process.stdout.write(readFileSync(${JSON.stringify(share)} + '/' + process.pid, 'utf8'));`;
    const res = spawnSync(process.execPath, ['--input-type=module', '-e', `import { readFileSync } from 'node:fs';\n${script}`], {
      encoding: 'utf8', timeout: SPAWN_TIMEOUT, env: { ...process.env, WORKKIT_TEST_SHARE: share, WORKKIT_TEST_COVERED: '1' },
    });
    assert.strictEqual(res.stdout, '0 0', `its file, got: ${res.stdout}${res.stderr}`);
  });
});

describe('run.js: a run beside the other runs of the computer', () => {
  test('beside a live run that leaves nothing over, --pool=2 over a and b runs a, then b, exits 0 and leaves that run\'s file', () => {
    const share = crowded();
    const { code, output, read } = runWith({ 'test/a.test.js': stamped('a', ['b']), 'test/b.test.js': stamped('b') }, ['--pool=2'], { env: { WORKKIT_TEST_SHARE: share } });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(read('stamps.txt'), 'start a\nend a\nstart b\nend b\n', `one span, then the other, got: ${output}`);
    assert.deepStrictEqual(fs.readdirSync(share), [String(process.pid)], 'the live run\'s file alone is left');
  });

  // Two processors leave one worker to share, so only a run that shares with none is as wide as its --pool.
  test('WORKKIT_TEST_SHARE=off on a computer of two processors: --pool=2 over two suites that wait for each other, and they meet', () => {
    assertMet(runWith(MEETING, ['--pool=2'], { env: { WORKKIT_TEST_SHARE: 'off', ...processors(2) } }), 'off');
  });

  test('a file two minutes old, as a run that was killed leaves one, counts for nothing: the two suites meet, and the file is gone', () => {
    const share = crowded(-2);
    assertMet(runWith(MEETING, ['--pool=2'], { env: { WORKKIT_TEST_SHARE: share, ...processors(3) } }), 'a file two minutes old');
    assert.deepStrictEqual(fs.readdirSync(share), [], 'its file is gone');
  });

  test('a shared folder that holds a person\'s own files, all two minutes old: the two suites meet, and every one of them stands', () => {
    const share = mkTmp('runner-share-');
    const old = (Date.now() / 1000) - 120;
    for (const [name, text] of [['notes.txt', '0 1000'], ['2024', 'a year in notes\n'], ['7', '']]) {
      fs.writeFileSync(path.join(share, name), text);
      fs.utimesSync(path.join(share, name), old, old);
    }
    assertMet(runWith(MEETING, ['--pool=2'], { env: { WORKKIT_TEST_SHARE: share, ...processors(3) } }), 'a person\'s own files');
    assert.deepStrictEqual(fs.readdirSync(share).sort(), ['2024', '7', 'notes.txt']);
  });

  test('the shared folder cleared while a run goes on: the run ends as it would, exit 0', () => {
    const share = mkTmp('runner-share-');
    const { code, output } = runWith({
      'test/a.test.js': SUITE(`test('clears the folder', () => { require('fs').rmSync(${JSON.stringify(share)}, { recursive: true }); });`),
      'test/b.test.js': SUITE("test('b', () => {});"),
      'test/c.test.js': SUITE("test('c', () => {});"),
    }, ['--pool=2'], { env: { WORKKIT_TEST_SHARE: share } });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
  });

  test('a file standing where the shared folder would be, on a computer of two processors: the two suites meet', () => {
    const share = path.join(mkTmp('runner-share-'), 'runs');
    fs.writeFileSync(share, 'in the way\n');
    assertMet(runWith(MEETING, ['--pool=2'], { env: { WORKKIT_TEST_SHARE: share, ...processors(2) } }), 'a file in the way');
  });

  // The crowded folder would leave the inner run one worker, and its two suites would never meet.
  test('a run a suite starts shares with no other run: beside a live run that leaves nothing over, its two suites meet', () => {
    const { code, output } = runWith({
      'test/outer.test.js': SUITE(`const { spawnSync } = require(${JSON.stringify(RUN_JS)});
test('starts a run of its own', () => {
  const res = spawnSync(process.execPath, [${JSON.stringify(RUNNER)}, '--pool=2'], { cwd: require('path').join(__dirname, '..', 'inner'), encoding: 'utf8' });
  assert.strictEqual(res.status, 0, String(res.stdout) + String(res.stderr));
});`),
      'inner/package.json': { name: 'inner', private: true },
      ...Object.fromEntries(Object.entries(MEETING).map(([file, text]) => [`inner/${file}`, text])),
    }, [], { env: { WORKKIT_TEST_SHARE: crowded() } });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✓ starts a run of its own'], `the inner run passed, got: ${output}`);
  });

  // Each package's suites stamp the root's one file, so the four spans read in the order they ran.
  test('a workspace root of two packages of two suites, beside a live run that leaves nothing over: all four suites run one after the other, exit 0', { skip: skipWithoutNpm() }, () => {
    const pkg = (name) => ({ name, private: true, scripts: { test: 'workkit test' } });
    const { code, output, read } = runWith({
      'package.json': { name: 'root', private: true, workspaces: ['packages/*'] },
      'packages/a/package.json': pkg('a'),
      'packages/a/test/a1.test.js': stamped('a1', ['a2', 'b1', 'b2'], '../../'),
      'packages/a/test/a2.test.js': stamped('a2', ['b1', 'b2'], '../../'),
      'packages/b/package.json': pkg('b'),
      'packages/b/test/b1.test.js': stamped('b1', ['b2'], '../../'),
      'packages/b/test/b2.test.js': stamped('b2', [], '../../'),
    }, [], { bins: [coreBin()], env: { WORKKIT_TEST_SHARE: crowded() } });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    const spans = ['a1', 'a2', 'b1', 'b2'].flatMap((name) => [`start ${name}`, `end ${name}`]);
    assert.deepStrictEqual((read('stamps.txt') || '').split('\n').filter(Boolean), spans, `one span after the other, got: ${output}`);
  });
});

describe('run.js: the file a run keeps in the shared folder', () => {
  // A suite whose one case holds until the world has a `go` file, then runs `last`.
  const held = (last = '') => SUITE(`${MEET}
test('holds', async (t) => {
  mark('ready');
  await t.waitFor(() => assert.ok(seen('go'), 'never let go'), { timeout: SPAWN_TIMEOUT });
  ${last}
});`);
  const letGo = (w) => w.write({ go: '' });

  for (const [how, last, end, exit, skip = false] of [
    ['passes', '', letGo, 0],
    ['ends with a failed case', "assert.fail('breaks');", letGo, 1],
    ['is ended by TERM', '', (w, runner) => runner.child.kill('SIGTERM'), 143, IS_WINDOWS && 'Windows ends the runner outright, so it removes nothing'],
  ]) {
    test(`a run that ${how}: its file, named by its pid, is there while a suite runs and gone once the run ended`, { skip }, async (t) => {
      const share = path.join(mkTmp('runner-share-'), 'not', 'made', 'yet');
      const w = mkWorld();
      w.write({ 'test/a.test.js': held(last) });
      const runner = w.start([], { env: { WORKKIT_TEST_SHARE: share } });
      try {
        await t.waitFor(() => assert.notStrictEqual(w.read('ready'), null, `the suite started, got: ${runner.output()}`), { timeout: SPAWN_TIMEOUT });
        assert.deepStrictEqual(fs.readdirSync(share), [String(runner.pid)], 'the run\'s own file while it goes on');
        end(w, runner);
        const { status } = await runner.done;
        assert.strictEqual(status, exit, `the run's exit, got: ${runner.output()}`);
        assert.deepStrictEqual(fs.readdirSync(share), [], 'no file once it ended');
      } finally {
        await runner.end('SIGKILL');
      }
    });
  }
});
