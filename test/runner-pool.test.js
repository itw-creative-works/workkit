// Tests for `--pool=<n>` on the kit's runner (packages/core/test/run.js): the
// parallel wave runs at most n suite files at once, the serial tail still runs
// after it, the flag is no suite path, and a bad or doubled flag stops the run
// before any suite starts, a package script's own flag included.

const assert = require('node:assert/strict');
const { describe, test } = require('./lib/harness');
const { linesOf, marksOf } = require('./lib/run-lists');
const { skipWithoutNpm, npmIn } = require('./lib/core-repo');
const { coreBin } = require('./lib/workkit-bin');
const {
  SUITE, MEET, meetCase, stamped, mkWorld,
} = require('./lib/runner-world');

// The world holding `files`, run with `args`; `read` is the world's own.
const runWith = (files, args) => {
  const w = mkWorld();
  w.write(files);
  return { ...w.run(args), read: w.read };
};

// Whether some line of `output` is `line` whole, the misuse line with nothing before or after.
const says = (output, line) => linesOf(output).includes(line);

describe('run.js: --pool sets how many suites run at once', () => {
  test('--pool=1 over a.test.js and b.test.js: the spans read start a, end a, start b, end b, exit 0', () => {
    const { code, output, read } = runWith({ 'test/a.test.js': stamped('a', ['b']), 'test/b.test.js': stamped('b') }, ['--pool=1']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(read('stamps.txt'), 'start a\nend a\nstart b\nend b\n', `one span, then the other, got: ${output}`);
  });

  test('--pool=2 over two suites that each wait for the other: both meet and pass, on any machine', () => {
    const meets = (me, other) => SUITE(`${MEET}\n${meetCase(me, other)}`);
    const { code, output } = runWith({ 'test/a.test.js': meets('a', 'b'), 'test/b.test.js': meets('b', 'a') }, ['--pool=2']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✓ a meets b', '✓ b meets a'], `both cases pass, got: ${output}`);
  });

  test('--pool=3 over a.test.js, b.test.js and c.serial.test.js: c starts only after a and b have both ended', () => {
    const { code, output, read } = runWith({
      'test/a.test.js': stamped('a', ['c']),
      'test/b.test.js': stamped('b', ['c']),
      'test/c.serial.test.js': stamped('c'),
    }, ['--pool=3']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    const stamps = (read('stamps.txt') || '').split('\n').filter(Boolean);
    assert.deepStrictEqual([...stamps].sort(), ['end a', 'end b', 'end c', 'start a', 'start b', 'start c'], `all six stamps, got: ${stamps}`);
    const at = (stamp) => stamps.indexOf(stamp);
    assert.ok(at('start c') > at('end a'), `c starts after a ends, got: ${stamps}`);
    assert.ok(at('start c') > at('end b'), `c starts after b ends, got: ${stamps}`);
  });

  test('test/a.test.js --pool=1 test/b.test.js over three suites: a and b run, c does not, and --pool=1 is no suite path', () => {
    const { code, output } = runWith({
      'test/a.test.js': SUITE("test('case of a', () => {});"),
      'test/b.test.js': SUITE("test('case of b', () => {});"),
      'test/c.test.js': SUITE("test('case of c', () => {});"),
    }, ['test/a.test.js', '--pool=1', 'test/b.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✓ case of a', '✓ case of b'], `a and b alone, got: ${output}`);
    assert.strictEqual(output.includes('No suite matches --pool=1'), false, `the flag read as a path, got: ${output}`);
  });

  test('--pool=1 --filter=alpha over cases alpha and beta: only alpha runs, exit 0', () => {
    const { code, output } = runWith({ 'test/x.test.js': SUITE("test('alpha', () => {});\ntest('beta', () => {});") }, ['--pool=1', '--filter=alpha']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(marksOf(output), ['✓ alpha'], `alpha alone, got: ${output}`);
  });
});

describe('run.js: a misused --pool stops the run before any suite', () => {
  const ONE = { 'test/x.test.js': SUITE("test('the x case', () => {});") };

  test('--pool=0, -1, 1.5, two and +2: each exits 1 naming its value, and no suite runs', () => {
    for (const value of ['0', '-1', '1.5', 'two', '+2']) {
      const { code, output } = runWith(ONE, [`--pool=${value}`]);
      assert.strictEqual(code, 1, `${value}: exit 1, got: ${output}`);
      assert.strictEqual(says(output, `--pool must be a whole number, 1 or more, got ${value}`), true, `${value}: the line naming it, got: ${output}`);
      assert.strictEqual(output.includes('▶'), false, `${value}: no suite ran, got: ${output}`);
    }
  });

  test('--pool=, a bare --pool, and --pool=1 --pool=2: exit 1 with their line, and no suite runs', () => {
    for (const [args, line] of [
      [['--pool='], '--pool needs a number'],
      [['--pool'], '--pool needs a number'],
      [['--pool=1', '--pool=2'], '--pool is given once'],
    ]) {
      const { code, output } = runWith(ONE, args);
      assert.strictEqual(code, 1, `${args.join(' ')}: exit 1, got: ${output}`);
      assert.strictEqual(says(output, line), true, `${args.join(' ')}: "${line}", got: ${output}`);
      assert.strictEqual(output.includes('▶'), false, `${args.join(' ')}: no suite ran, got: ${output}`);
    }
  });

  // npm appends the typed flag to the script's, so the run sees --pool twice.
  test('a package whose script is workkit test --pool=1: npm test -- --pool=4 exits 1 with --pool is given once, and no suite runs', { skip: skipWithoutNpm() }, () => {
    const w = mkWorld();
    w.write({
      'package.json': { name: 'pooled', private: true, scripts: { test: 'workkit test --pool=1' } },
      'test/x.test.js': SUITE("test('the x case', () => {});"),
    });
    const { code, output } = npmIn(w.root, ['test', '--', '--pool=4'], { bins: [coreBin()] });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.strictEqual(says(output, '--pool is given once'), true, `the given-once line, got: ${output}`);
    assert.strictEqual(output.includes('▶') || output.includes('the x case'), false, `no suite ran, got: ${output}`);
  });
});
