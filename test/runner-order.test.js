// Tests for the order of a run's suites (packages/core/test/run.js and lib/suite-times.js): a wave
// wider than one starts with what has no time yet, then with what took longest last time; the file a
// run keeps those times in; and the lists after the totals, by name whatever ended first. That a block
// prints as its suite ends is test/runner.test.js's. Each case's computer has an account of its own.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, seeded,
} = require('./lib/harness');
const { listsOf, marksOf } = require('./lib/run-lists');
const {
  SUITE, MEET, WORKERS, HARNESS, computer, onAccount, timesIn, keptIn, accountKeeping, mkWorld, runWith,
} = require('./lib/runner-world');
const { STAYS } = require('./lib/supervise');

/** A suite whose one case writes `name` down as it starts, then runs `body` on its context `t`. */
const starts = (name, body = '') => SUITE(`${MEET}
test('${name}', async (t) => {
  mark('starts.txt', '${name}\\n');
  ${body}
});`);

/** starts, holding until `other` has started too, so nothing that waits for its worker starts before both have. */
const beside = (name, other) => starts(name, `await t.waitFor(() => assert.ok(fs.readFileSync(path.join(root, 'starts.txt'), 'utf8').split('\\n').includes('${other}'), '${other} never started beside ${name}'), { timeout: SPAWN_TIMEOUT });`);

const startsOf = (w) => (w.read('starts.txt') || '').split('\n').filter(Boolean);

// Every timed world is this package, a scoped name, so its runs keep one file.
const PACKAGE = { 'package.json': { name: '@timed/kit', private: true } };

/**
 * An account's home after one run of PACKAGE that timed a and y as quick, and b and z as slower: b waits for
 * a's worker to end, y's has ended before z starts, and each then holds for as long again as the run had gone.
 */
const copyTimes = seeded((account) => {
  const again = 'await sleep(Date.now() - Number(process.env.WORKKIT_CASE_RUN_BEGAN));';
  const w = mkWorld();
  w.write({
    ...PACKAGE,
    'test/a.test.js': SUITE(`${MEET}${WORKERS}\nmarkWorker('a');\ntest('a', () => {});`),
    'test/b.test.js': SUITE(`${MEET}${WORKERS}\ntest('b', async (t) => { await workerEnds(t, 'a'); ${again} });`),
    'test/y.serial.test.js': SUITE("test('y', () => {});"),
    'test/z.serial.test.js': SUITE(`${MEET}\ntest('z', async () => { ${again} });`),
  });
  const { code, output } = w.run(['--pool=2'], { env: { ...onAccount(account), WORKKIT_CASE_RUN_BEGAN: String(Date.now()) } });
  assert.strictEqual(code, 0, `the run that times them: exit 0, got: ${output}`);
});

/** A fresh account home holding those times. */
const timedAccount = () => {
  const account = mkTmp('runner-account-');
  copyTimes(account);
  return account;
};

describe('run.js: the order suites start in', () => {
  test('--pool=2 over a timed quick, b timed slow and c with no time: b and c start before a, and the serial tail still runs y, then the slower z', () => {
    const { code, output, read } = runWith({
      ...PACKAGE,
      'test/a.test.js': starts('a'),
      'test/b.test.js': beside('b', 'c'),
      'test/c.test.js': beside('c', 'b'),
      'test/y.serial.test.js': starts('y'),
      'test/z.serial.test.js': starts('z'),
    }, ['--pool=2'], { env: onAccount(timedAccount()) });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    const order = startsOf({ read });
    assert.deepStrictEqual(order.slice(0, 2).sort(), ['b', 'c'], `the slow one and the one with no time first, got: ${order}`);
    assert.deepStrictEqual(order.slice(2), ['a', 'y', 'z'], `the quick one, then the tail by name, got: ${order}`);
  });

  test('--pool=1 over the same three: a, b, c, by name', () => {
    const { code, output, read } = runWith({
      ...PACKAGE, 'test/a.test.js': starts('a'), 'test/b.test.js': starts('b'), 'test/c.test.js': starts('c'),
    }, ['--pool=1'], { env: onAccount(timedAccount()) });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(startsOf({ read }), ['a', 'b', 'c'], `by name, got: ${output}`);
  });

  // Had c's run dropped a's time, a would have none and start first.
  test('a run of c alone keeps the times of a and b: the next run at --pool=2 starts b and d, which has no time, before a', () => {
    const env = onAccount(timedAccount());
    const w = mkWorld();
    w.write({ ...PACKAGE, 'test/c.test.js': starts('c') });
    const alone = w.run(['test/c.test.js'], { env });
    assert.strictEqual(alone.code, 0, `c alone: exit 0, got: ${alone.output}`);
    fs.rmSync(path.join(w.root, 'test', 'c.test.js'));
    w.write({
      'starts.txt': '', 'test/a.test.js': starts('a'), 'test/b.test.js': beside('b', 'd'), 'test/d.test.js': beside('d', 'b'),
    });
    const { code, output } = w.run(['--pool=2'], { env });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    const order = startsOf(w);
    assert.deepStrictEqual([...order.slice(0, 2).sort(), ...order.slice(2)], ['b', 'd', 'a'], `a last, got: ${order}`);
  });
});

describe('suite-times.js: the file a run keeps its suites\' times in', () => {
  const PASSES = { 'test/a.test.js': SUITE("test('a', () => {});"), 'test/b.test.js': SUITE("test('b', () => {});") };

  // The world itself is such a throwaway folder.
  test('case 64: it sits in the account\'s home, named by the package, or by the folder where there is no package.json; a throwaway folder with none leaves no file', () => {
    for (const [what, folder, files, kept] of [
      ['a package with a name in a throwaway folder', '', { 'package.json': { name: 'timed', private: true } }, ['timed.json']],
      ['a folder inside one', 'plain', {}, ['plain.json']],
      ['the throwaway folder itself', '', {}, []],
    ]) {
      const account = mkTmp('runner-account-');
      const w = mkWorld();
      w.write(Object.fromEntries(Object.entries({ ...files, ...PASSES }).map(([rel, body]) => [path.join(folder, rel), body])));
      const { code, output } = w.run([], { cwd: folder, env: onAccount(account) });
      assert.strictEqual(code, 0, `${what}: exit 0, got: ${output}`);
      const times = timesIn(account);
      assert.deepStrictEqual(fs.existsSync(times) ? fs.readdirSync(times) : [], kept, what);
    }
  });

  test('under WORKKIT_TEST_SHARE=off a run writes nothing in the account\'s home', () => {
    const account = mkTmp('runner-account-');
    const { code, output } = runWith(PASSES, [], { env: computer({ account }) });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(fs.readdirSync(account), []);
  });

  // A suite with cases left out is no measure of the whole suite.
  test('a run under --filter keeps no times', () => {
    const account = mkTmp('runner-account-');
    const { code, output } = runWith(PASSES, ['--filter=a'], { env: onAccount(account) });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(fs.readdirSync(account), [], 'nothing in the account\'s home');
  });

  // Each ends where it breaks, so none says how long the whole of it takes.
  test('a red suite keeps the time it had before: one with a red case, one that dies as it loads and one ended at its limit; the green one beside them has a new one', () => {
    const before = Object.fromEntries(['a', 'breaks', 'dies', 'hangs'].map((name) => [`test/${name}.test.js`, 900000]));
    const account = accountKeeping(before);
    const { code, output } = runWith({
      'package.json': { name: 'timed', private: true },
      'test/a.test.js': PASSES['test/a.test.js'],
      'test/breaks.test.js': SUITE("test('breaks', () => { assert.fail('broken'); });"),
      'test/dies.test.js': SUITE("throw new Error('dies as it loads');"),
      'test/hangs.test.js': SUITE(`const { suiteTimeout } = require(${JSON.stringify(HARNESS)});\nsuiteTimeout(1000);\ntest('hangs', () => new Promise(() => { ${STAYS}; }));`),
    }, [], { env: onAccount(account) });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.match(output, /timed out after 1000ms/, `the last one is ended, got: ${output}`);
    const { 'test/a.test.js': own, ...red } = keptIn(account, 'timed');
    assert.deepStrictEqual({ 'test/a.test.js': 900000, ...red }, before);
    assert.ok(own > 0 && own !== 900000, `a: ${own}`);
  });

  test('a times file that cannot be read counts as none: over half a JSON, null and a folder in its place the run passes, and it writes a readable one where it can', () => {
    const files = { 'package.json': { name: 'timed', private: true }, ...PASSES };
    for (const [what, put, writable] of [
      ['half a JSON', (file) => fs.writeFileSync(file, '{"test/a.test.js":'), true],
      ['null', (file) => fs.writeFileSync(file, 'null\n'), true],
      ['a folder', (file) => fs.mkdirSync(file), false],
    ]) {
      const account = mkTmp('runner-account-');
      const file = path.join(timesIn(account), 'timed.json');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      put(file);
      const { code, output } = runWith(files, ['--pool=2'], { env: onAccount(account) });
      assert.strictEqual(code, 0, `${what}: exit 0, got: ${output}`);
      assert.deepStrictEqual(marksOf(output).sort(), ['✓ a', '✓ b'], `${what}: both ran, got: ${output}`);
      if (writable) assert.notStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), null, `${what}: this run's times took its place`);
    }
  });
});

describe('run.js: the lists after the totals', () => {
  test('a ends after b: the skipped cases and the failures still list a\'s before b\'s', () => {
    const cases = (name) => `test('${name} parks', { skip: '${name} later' }, () => {});`;
    const { code, output } = runWith({
      'test/a.test.js': SUITE(`${MEET}${WORKERS}\n${cases('a')}\ntest('a breaks', async (t) => { await workerEnds(t, 'b'); assert.fail('a broke'); });`),
      'test/b.test.js': SUITE(`${MEET}${WORKERS}\nmarkWorker('b');\n${cases('b')}\ntest('b breaks', () => { assert.fail('b broke'); });`),
    }, ['--pool=2']);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    const listed = (word) => listsOf(output).flatMap((line) => line.match(new RegExp(`test/([ab])\\.test\\.js › \\1 ${word}`))?.[1] ?? []);
    assert.deepStrictEqual(listed('parks'), ['a', 'b'], `the skips by name, got: ${output}`);
    assert.deepStrictEqual(listed('breaks'), ['a', 'b'], `the failures by name, got: ${output}`);
  });
});
