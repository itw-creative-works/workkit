// Tests for WORKKIT_TEST_DONE on the kit's runner (packages/core/test/run.js and lib/done-suites.js): the
// file one full run hands the next, which leaves out the suites and packages it holds as green. The file's
// format is the runner's own, so one run writes it and the next reads it. Who starts it, keeps it and
// takes it away is npm's script shell, whose own suites test that.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, SPAWN_TIMEOUT,
} = require('./lib/harness');
const { linesOf, listsOf, headingsOf } = require('./lib/run-lists');
const { skipWithoutNpm } = require('./lib/core-repo');
const { IS_WINDOWS } = require('./lib/platform');
const { coreBin } = require('./lib/workkit-bin');
const { SUITE, MEET, mkWorld } = require('./lib/runner-world');
const { begin, markRun } = require('../packages/core/test/lib/done-suites.js');

/** A file begun for one code id and seal, as the script shell begins it: no run has written to it. */
const begun = () => {
  const file = path.join(mkTmp('runner-done-'), 'done');
  begin(file, { tree: 'the code', seal: 'the seal' });
  return file;
};

/**
 * A suite whose one case adds its `name` to the root's ran.txt, with what it reads of WORKKIT_TEST_DONE,
 * then runs `body` on its context `t`; `prefix` is the path from its start folder to the root.
 */
const says = (name, body = '', prefix = '') => SUITE(`${MEET}
test('${name}', async (t) => {
  mark('${prefix}ran.txt', '${name} ' + (process.env.WORKKIT_TEST_DONE ?? 'sees none') + '\\n');
  ${body}
});`);

/** A suite red until the root holds `fixed`, which changes nothing the runner knows of. */
const redUntilFixed = (name, prefix = '') => says(name, `assert.ok(seen('${prefix}fixed'), 'not fixed yet');`, prefix);

/**
 * One call of the runner in the world `w` under the done file: its exit, its output, the names of the suites that ran, sorted,
 * and `said`, the line it leaves suites and packages out by, null when it printed none. It is a root run of its own, its start
 * marked in the file as the script shell marks it, unless `isNext` says it is the next call of the run before it.
 */
const runUnder = (w, file, { args = [], env = {}, isNext = false, ...opts } = {}) => {
  w.write({ 'ran.txt': '' });
  if (!isNext) markRun(file);
  const { code, output } = w.run(args, { ...opts, env: { ...env, WORKKIT_TEST_DONE: file } });
  const lines = linesOf(output);
  const at = lines.findIndex((line) => line.includes('left out'));
  const heading = lines.findIndex((line) => line.startsWith('▶'));
  assert.ok(at < 0 || heading < 0 || at < heading, `what is left out is said first, got: ${output}`);
  const ran = w.read('ran.txt').split('\n').filter(Boolean).map((line) => line.split(' '));
  assert.deepStrictEqual(ran.filter(([, ...sees]) => sees.join(' ') !== 'sees none'), [], 'no suite sees the variable');
  return {
    code, output, ran: ran.map(([name]) => name).sort(), said: at < 0 ? null : lines[at],
  };
};

const leftOut = (suites, packages) => `${suites} suites and ${packages} packages were green on exactly this code in the run before, so they are left out`;

/** The suites a run names, after its totals, as red before and green now. */
const greenNow = (output) => listsOf(output).filter((line) => line.startsWith('red before')).map((line) => line.replace('red before, green now with no change: ', ''));

// Three suites, b red until fixed: one in the wave each side of it, and one in the serial tail.
const THREE = { 'test/a.test.js': says('a'), 'test/b.test.js': redUntilFixed('b'), 'test/c.serial.test.js': says('c') };

describe('run.js: WORKKIT_TEST_DONE leaves out what ended green', () => {
  test('of a, b and c only b is red: the next two runs on the file run b alone, and the one it passes in exits 0 and names it after the totals', () => {
    const w = mkWorld();
    w.write(THREE);
    const file = begun();
    const first = runUnder(w, file);
    assert.strictEqual(first.code, 1, `the first run: exit 1, got: ${first.output}`);
    assert.deepStrictEqual([first.ran, first.said], [['a', 'b', 'c'], null], `the first run leaves nothing out, got: ${first.output}`);

    const second = runUnder(w, file);
    assert.strictEqual(second.code, 1, `b still red: exit 1, got: ${second.output}`);
    assert.deepStrictEqual([second.ran, second.said], [['b'], leftOut(2, 0)], `b alone, got: ${second.output}`);
    assert.deepStrictEqual(greenNow(second.output), [], `b is not green yet, got: ${second.output}`);

    w.write({ fixed: '' });
    const third = runUnder(w, file);
    assert.strictEqual(third.code, 0, `b green: exit 0, got: ${third.output}`);
    assert.deepStrictEqual([third.ran, third.said], [['b'], leftOut(2, 0)], `b alone again, got: ${third.output}`);
    assert.deepStrictEqual(greenNow(third.output), ['test/b.test.js'], `b named after the totals, got: ${third.output}`);
  });

  test('a file that holds every suite as green: the next run starts none of them and exits 0', () => {
    const w = mkWorld();
    w.write({ 'test/a.test.js': says('a'), 'test/b.test.js': says('b') });
    const file = begun();
    assert.strictEqual(runUnder(w, file).code, 0, 'the first run is green');
    const { code, output, ran, said } = runUnder(w, file);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual([ran, headingsOf(output), said], [[], [], leftOut(2, 0)], `nothing ran, got: ${output}`);
  });

  // Package c's first suite has the root's own name, test/r1.test.js, so a suite known by its name alone would be left out of c.
  test('two green root suites, green packages a and b and a red c: the next run starts c alone, and whole', { skip: skipWithoutNpm() }, () => {
    const pkg = (name, suites) => ({
      [`packages/${name}/package.json`]: { name, private: true, scripts: { test: 'workkit test' } },
      ...Object.fromEntries(Object.entries(suites).map(([suite, text]) => [`packages/${name}/test/${suite}.test.js`, text])),
    });
    const up = '../../';
    const w = mkWorld();
    w.write({
      'package.json': { name: 'root', private: true, workspaces: ['packages/*'] },
      'test/r1.test.js': says('r1'),
      'test/r2.test.js': says('r2'),
      ...pkg('a', { a: says('a', '', up) }),
      ...pkg('b', { b: says('b', '', up) }),
      ...pkg('c', { r1: says('c1', '', up), c2: redUntilFixed('c2', up) }),
    });
    const file = begun();
    const opts = { bins: [coreBin()] };
    const first = runUnder(w, file, opts);
    assert.strictEqual(first.code, 1, `c red: exit 1, got: ${first.output}`);
    assert.deepStrictEqual(first.ran, ['a', 'b', 'c1', 'c2', 'r1', 'r2'], `all six ran, got: ${first.output}`);
    w.write({ fixed: '' });
    const { code, output, ran, said } = runUnder(w, file, opts);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual([ran, said], [['c1', 'c2'], leftOut(2, 2)], `c alone, both its suites, got: ${output}`);
    assert.deepStrictEqual(greenNow(output), ['c'], `the package named after the totals, got: ${output}`);
  });

  test('a skips one of its cases: the next run on the file runs a again and names the skip again, and leaves only b and d out', () => {
    const w = mkWorld();
    w.write({
      'test/a.test.js': `${says('a')}test('a parks', { skip: 'no board' }, () => {});\n`, 'test/b.test.js': says('b'), 'test/c.test.js': redUntilFixed('c'), 'test/d.test.js': says('d'),
    });
    const file = begun();
    assert.strictEqual(runUnder(w, file).code, 1, 'c is red');
    w.write({ fixed: '' });
    const { code, output, ran, said } = runUnder(w, file);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual([ran, said], [['a', 'c'], leftOut(2, 0)], `a and c ran, got: ${output}`);
    assert.ok(listsOf(output).some((line) => line.includes('test/a.test.js › a parks: no board')), `the skip in the list, got: ${output}`);
  });

  // FOO stands for the variable a script sets apart in each half, `FOO=1 workkit test && FOO=2 workkit test`.
  test('the same three suites run twice, under FOO=1 and FOO=2, b red in the second half: the second leaves nothing out, and again, the first half runs none and the second b alone', () => {
    const w = mkWorld();
    w.write({ 'test/a.test.js': says('a'), 'test/b.test.js': says('b', "assert.notStrictEqual(process.env.FOO, '2', 'b breaks under 2');"), 'test/c.test.js': says('c') });
    const file = begun();
    const half = (FOO) => {
      const { code, ran, said } = runUnder(w, file, { env: { FOO }, isNext: FOO === '2' });
      return { code, ran, said };
    };
    assert.deepStrictEqual(half('1'), { code: 0, ran: ['a', 'b', 'c'], said: null }, 'the first half');
    assert.deepStrictEqual(half('2'), { code: 1, ran: ['a', 'b', 'c'], said: null }, 'the second half');
    assert.deepStrictEqual(half('1'), { code: 0, ran: [], said: leftOut(3, 0) }, 'the first half again');
    assert.deepStrictEqual(half('2'), { code: 1, ran: ['b'], said: leftOut(2, 0) }, 'the second half again');
  });

  // Suite a holds each call until both are under way. What two equal calls leave behind, one after the other, is
  // test/scripts/again.test.js's.
  test('two equal calls at one moment, both green: the next run leaves nothing out, since a green of one says nothing of the other', async () => {
    const w = mkWorld();
    w.write({
      'test/a.test.js': says('a', `mark('came', '.');
  await t.waitFor(() => assert.ok(fs.readFileSync(path.join(root, 'came'), 'utf8').length > 1, 'the other call never came'), { timeout: SPAWN_TIMEOUT });`),
    });
    const file = begun();
    const calls = [w.start([], { env: { WORKKIT_TEST_DONE: file } }), w.start([], { env: { WORKKIT_TEST_DONE: file } })];
    try {
      const ends = await Promise.all(calls.map((call) => call.done));
      assert.deepStrictEqual(ends.map(({ status }) => status), [0, 0], `both calls are green, got: ${calls.map((call) => call.output()).join('\n')}`);
    } finally {
      await Promise.all(calls.map((call) => call.end('SIGKILL')));
    }
    const { code, output, ran, said } = runUnder(w, file);
    assert.deepStrictEqual([code, ran, said], [0, ['a'], null], `a ran, got: ${output}`);
  });

  test('a green under --filter counts for that filter alone: the whole run after it still runs the suite, and its other case fails it', () => {
    const w = mkWorld();
    w.write({ 'test/a.test.js': `${says('alpha')}test('beta', () => { assert.fail('beta broke'); });\n` });
    const file = begun();
    const narrow = runUnder(w, file, { args: ['--filter=alpha'] });
    assert.strictEqual(narrow.code, 0, `alpha alone: exit 0, got: ${narrow.output}`);
    const whole = runUnder(w, file);
    assert.deepStrictEqual([whole.code, whole.ran, whole.said], [1, ['alpha'], null], `both cases ran, got: ${whole.output}`);
  });

  // The older run's suite holds until the newer one has begun the file, so its end lands in the newer one's file.
  test('an older run still going when a newer one begins the file for other code: the older one\'s green counts for nothing', async (t) => {
    const w = mkWorld();
    w.write({ 'test/a.test.js': says('a', "await t.waitFor(() => assert.ok(seen('fixed'), 'never let go'), { timeout: SPAWN_TIMEOUT });") });
    const file = begun();
    const older = w.start([], { env: { WORKKIT_TEST_DONE: file } });
    try {
      await t.waitFor(() => assert.match(w.read('ran.txt') || '', /^a /, `the older run's suite started, got: ${older.output()}`), { timeout: SPAWN_TIMEOUT });
      begin(file, { tree: 'other code', seal: 'the seal' });
      w.write({ fixed: '' });
      const { status } = await older.done;
      assert.strictEqual(status, 0, `the older run: exit 0, got: ${older.output()}`);
    } finally {
      await older.end('SIGKILL');
    }
    const { code, output, ran, said } = runUnder(w, file);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual([ran, said], [['a'], null], `a ran, got: ${output}`);
  });

  test('a run started in inner/ on the same file leaves the root\'s suite of the same name to run', () => {
    const w = mkWorld();
    w.write({
      'inner/package.json': { name: 'inner', private: true },
      'inner/test/a.test.js': says('inner', '', '../'),
      'test/a.test.js': says('outer'),
    });
    const file = begun();
    const inner = runUnder(w, file, { cwd: 'inner' });
    assert.deepStrictEqual([inner.code, inner.ran], [0, ['inner']], `the run in inner/, got: ${inner.output}`);
    const outer = runUnder(w, file);
    assert.deepStrictEqual([outer.code, outer.ran], [0, ['outer']], `the run in the root, got: ${outer.output}`);
  });

  // The runner writes one line as it starts and one for each suite that ends, so the second is a's: a is all that can have ended.
  test('a run killed once a has ended green and while b runs: the next run leaves a out and runs b', async (t) => {
    const w = mkWorld();
    w.write({
      'test/a.test.js': says('a'),
      'test/b.test.js': says('b', "await t.waitFor(() => assert.ok(seen('fixed'), 'never let go'), { timeout: SPAWN_TIMEOUT });"),
    });
    const file = begun();
    const linesNow = () => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).length;
    const before = linesNow();
    const runner = w.start(['--pool=2'], { env: { WORKKIT_TEST_DONE: file } });
    try {
      await t.waitFor(() => {
        assert.deepStrictEqual(headingsOf(runner.output()), ['test/a.test.js'], `a's block, got: ${runner.output()}`);
        assert.match(w.read('ran.txt') || '', /^b /m, 'b runs');
        assert.strictEqual(linesNow(), before + 2, 'the run wrote its start and a\'s end to its file');
      }, { timeout: SPAWN_TIMEOUT });
    } finally {
      await runner.end('SIGKILL');
    }
    w.write({ fixed: '' });
    const { code, output, ran } = runUnder(w, file);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(ran, ['b'], `b alone, got: ${output}`);
    // Windows ends the tree one program at a time, so there the runner may see b end first and note it red.
    if (!IS_WINDOWS) assert.deepStrictEqual(greenNow(output), [], `b was never red, got: ${output}`);
  });

  test('a file the runner did not write, missing, empty, null or a list of the suites\' names: every suite runs, and nothing is said to be left out', () => {
    for (const [what, text] of [['missing'], ['empty', ''], ['null', 'null\n'], ['a list of names', 'test/a.test.js\ntest/b.test.js\n']]) {
      const w = mkWorld();
      w.write({ 'test/a.test.js': says('a'), 'test/b.test.js': says('b') });
      const file = path.join(mkTmp('runner-done-'), 'done');
      if (text !== undefined) fs.writeFileSync(file, text);
      const { code, output, ran, said } = runUnder(w, file, { isNext: true });
      assert.strictEqual(code, 0, `${what}: exit 0, got: ${output}`);
      assert.deepStrictEqual([ran, said], [['a', 'b'], null], `${what}: both ran, got: ${output}`);
    }
  });
});
