// Tests for a quoted pattern as a suite path in the kit's runner
// (packages/core/test/run.js): handed over as one argument, it stands for the
// suites it matches, as if each had been typed, and picks none a folder would not.

const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('./lib/harness');
const { linesOf, headingsOf } = require('./lib/run-lists');
const { SUITE, mkWorld } = require('./lib/runner-world');

const PASSES = SUITE("test('passes', () => {});");

// A scratch repo holding a passing suite at each path, beside any other files.
const worldOf = (suites, files = {}) => {
  const w = mkWorld();
  w.write({ ...files, ...Object.fromEntries(suites.map((rel) => [rel, PASSES])) });
  return w;
};

const TREE = ['test/a.test.js', 'test/deep/b.test.js', 'other/c.test.js'];

// The run of `args` passes, and the suites it headed are `suites`, in any order.
const assertRuns = (w, args, suites) => {
  const { code, output } = w.run(args);
  assert.strictEqual(code, 0, `${args.join(' ')}: exit 0, got: ${output}`);
  assert.deepStrictEqual(headingsOf(output).sort(), suites, `${args.join(' ')}: the suites that ran, got: ${output}`);
};

// The run of `args` fails before any suite, `arg` the one argument it names.
const assertNoMatch = (w, args, arg, opts) => {
  const { code, output } = w.run(args, opts);
  assert.strictEqual(code, 1, `${args.join(' ')}: exit 1, got: ${output}`);
  const named = linesOf(output).filter((line) => line.includes('No suite matches'));
  assert.strictEqual(named.length, 1, `${args.join(' ')}: one argument named, got: ${output}`);
  assert.ok(named[0].endsWith(`No suite matches ${arg}`), `${args.join(' ')}: it names ${arg} as typed, got: ${output}`);
  assert.deepStrictEqual(headingsOf(output), [], `${args.join(' ')}: no suite ran, got: ${output}`);
};

describe('run.js: a quoted pattern', () => {
  test('test/**/*.test.js runs the suites under test at any depth, and none elsewhere', () => {
    assertRuns(worldOf(TREE), ['test/**/*.test.js'], ['test/a.test.js', 'test/deep/b.test.js']);
  });

  test('* stays in its folder, and {a,deep/b} is either', () => {
    const w = worldOf(TREE);
    assertRuns(w, ['test/*.test.js'], ['test/a.test.js']);
    assertRuns(w, ['test/{a,deep/b}.test.js'], ['test/a.test.js', 'test/deep/b.test.js']);
  });

  test('a leading ./, a \\ for each / and an absolute pattern inside the start folder each read as a path does', () => {
    const w = worldOf(TREE);
    for (const arg of ['./test/*.test.js', '.\\test\\*.test.js', path.join(w.root, 'test', '*.test.js')]) {
      assertRuns(w, [arg], ['test/a.test.js']);
    }
  });

  test('a pattern matching no suite, or resolving outside the start folder, fails the run naming it alone, a good argument beside it or not', () => {
    const w = worldOf(TREE);
    assertNoMatch(w, ['test/*.nope.test.js'], 'test/*.nope.test.js');
    assertNoMatch(w, ['test/*.test.js', './other/*.nope.test.js'], './other/*.nope.test.js');
    // From test/, the pattern's one match is a real suite of the folder above.
    assertNoMatch(w, ['*.test.js', '../other/*.test.js'], '../other/*.test.js', { cwd: 'test' });
  });

  test('a file the bare run skips does not run, though the pattern matches it', () => {
    const skipped = ['node_modules/m', '_drafts/u', '.hidden/h', 'nested/p', '_draft', '.dot', 'ignored'];
    const w = worldOf(['test/a.test.js', 'test/deep/b.test.js', ...skipped.map((name) => `test/${name}.test.js`)], {
      '.gitignore': 'test/ignored.test.js\n',
      'test/nested/package.json': { name: 'nested', private: true },
    });
    assertRuns(w, ['test/**/*.test.js'], ['test/a.test.js', 'test/deep/b.test.js']);
    assertRuns(w, [`test/{a,${skipped.join(',')}}.test.js`], ['test/a.test.js']);
  });

  test('a git-ignored out: out/*.test.js runs its suite, and **/*.test.js does not', () => {
    const w = worldOf(['out/a.test.js', 'test/b.test.js'], { '.gitignore': 'out/\n' });
    assertRuns(w, ['out/*.test.js'], ['out/a.test.js']);
    assertRuns(w, ['**/*.test.js'], ['test/b.test.js']);
  });

  test('a folder steps aside for a pattern matching inside it, and a pattern never steps aside for a path it matches', () => {
    const w = worldOf([...TREE, 'test/z.test.js']);
    assertRuns(w, ['test', 'test/deep/*.test.js'], ['test/deep/b.test.js']);
    assertRuns(w, ['test/*.test.js', 'test/a.test.js'], ['test/a.test.js', 'test/z.test.js']);
  });

  // Read as patterns, test/[id].test.js would run i, and [lang] would run l's suite.
  test('a suite or a folder whose own name holds brackets is that path, never a pattern', () => {
    const w = worldOf(['test/[id].test.js', 'test/i.test.js', '[lang]/x.test.js', 'l/x.test.js']);
    assertRuns(w, ['test/[id].test.js'], ['test/[id].test.js']);
    assertRuns(w, ['[lang]'], ['[lang]/x.test.js']);
  });
});
