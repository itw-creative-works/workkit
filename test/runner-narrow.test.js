// Tests for a named path narrowing a named folder in the kit's runner
// (packages/core/test/run.js): a folder named beside a path inside it steps aside,
// git-ignored or not and in either order, a folder with no named path inside it
// keeps every suite under it, and a path naming no suite still fails the run.

const assert = require('node:assert/strict');
const { describe, test } = require('./lib/harness');
const { linesOf, headingsOf } = require('./lib/run-lists');
const { SUITE, mkWorld } = require('./lib/runner-world');

// A git work tree whose .gitignore holds out/, with two passing suites under it.
const IGNORED = {
  '.gitignore': 'out/\n',
  'out/a.test.js': SUITE("test('a case', () => {});"),
  'out/b.test.js': SUITE("test('b case', () => {});"),
};

// Suites git does not ignore: one under test/x, one beside it, one under other/.
const TRACKED = {
  'test/x/c.test.js': SUITE("test('c case', () => {});"),
  'test/d.test.js': SUITE("test('d case', () => {});"),
  'other/e.test.js': SUITE("test('e case', () => {});"),
};

describe('run.js: a named path inside a named folder', () => {
  test('out out/a.test.js and out/a.test.js out, out/ git-ignored: each runs a and not b', () => {
    for (const args of [['out', 'out/a.test.js'], ['out/a.test.js', 'out']]) {
      const w = mkWorld();
      w.write(IGNORED);
      const { code, output } = w.run(args);
      assert.strictEqual(code, 0, `${args.join(' ')}: exit 0, got: ${output}`);
      assert.deepStrictEqual(headingsOf(output), ['out/a.test.js'], `${args.join(' ')}: only out/a.test.js ran, got: ${output}`);
    }
  });

  test('test test/x, both tracked: c runs and d does not', () => {
    const w = mkWorld();
    w.write(TRACKED);
    const { code, output } = w.run(['test', 'test/x']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(headingsOf(output), ['test/x/c.test.js'], `only test/x/c.test.js ran, got: ${output}`);
  });

  test('test other test/x: c and e run, d does not, since other holds no named path', () => {
    const w = mkWorld();
    w.write(TRACKED);
    const { code, output } = w.run(['test', 'other', 'test/x']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(headingsOf(output).sort(), ['other/e.test.js', 'test/x/c.test.js'], `c and e ran, d did not, got: ${output}`);
  });

  test('out out/missing.test.js: exit 1 with No suite matches out/missing.test.js, and nothing runs', () => {
    const w = mkWorld();
    w.write(IGNORED);
    const { code, output } = w.run(['out', 'out/missing.test.js']);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.strictEqual(linesOf(output).some((line) => line.endsWith('No suite matches out/missing.test.js')), true, `the line naming it, got: ${output}`);
    assert.deepStrictEqual(headingsOf(output), [], `no suite ran, got: ${output}`);
  });
});
