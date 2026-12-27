// Tests for `workkit proof red` in a repo whose node_modules git tracks, or neither tracks nor
// ignores: the copy reaches the live folder through links there, so every live file must stand
// after the run, a changed one, a deleted one and a named one too.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { treeOf, takeSnapshot } = require('../lib/red-snapshot');
const {
  mkWorld, runScript, TEST_OF, lines, field, cleanup, assertNoWorktree,
} = require('../lib/red-proof-world');

const INDEX = 'node_modules/tiny/index.js';
const TWO = 'node_modules/tiny/two.js';

/** A world with a root package and a dependency of two files, git ignoring neither; `tracked` commits them. */
const mkModules = ({ tracked }) => {
  const w = mkWorld();
  w.write('package.json', `${JSON.stringify({ name: 'root', private: true })}\n`);
  w.write('.gitignore', '\n');
  w.git('add', '-A');
  w.git('commit', '-q', '-m', 'a root package');
  w.write(INDEX, 'module.exports = 5;\n');
  w.write(TWO, 'module.exports = 50;\n');
  if (tracked) {
    w.git('add', '-A');
    w.git('commit', '-q', '-m', 'the dependency');
  }
  return w;
};

/** The proof of `src/x.js` and `more`, whose command prints the dependency's value as `tiny` and fails on the snapshot's x. */
const prove = (w, more = [], flags = []) => {
  w.write('src/x.js', 'module.exports = 2;\n');
  w.write('tests/x.test.js', `console.log('tiny', require('tiny'));\n${TEST_OF(2)}`);
  return runScript(w, [...flags, 'src/x.js', ...more, '--', 'node', 'tests/x.test.js']);
};

const modulesOf = (w) => treeOf(path.join(w.repo, 'node_modules'));

const assertRed = ({ code, out, err }) => {
  assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}${err}`);
  assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
};

describe('red-proof: a node_modules git does not ignore', () => {
  for (const tracked of [true, false]) {
    const kind = tracked ? 'tracked' : 'untracked';

    test(`${kind}, one file edited since the claim: the copy has the edit, red, the live folder whole`, () => {
      const w = mkModules({ tracked });
      takeSnapshot(w);
      w.write(INDEX, 'module.exports = 55;\n');
      const before = modulesOf(w);
      const res = prove(w);
      assert.deepStrictEqual(modulesOf(w), before, 'the live node_modules is as it was');
      assert.strictEqual(field(res.out, 'tiny'), '55', `the copy has the live version: ${res.out}${res.err}`);
      assertRed(res);
      assertNoWorktree(w);
      cleanup(w.dir);
    });

    test(`${kind}, one file edited before the claim and one deleted after it: the copy has the edit, red, the live folder as it was`, () => {
      const w = mkModules({ tracked });
      w.write(INDEX, 'module.exports = 55;\n');
      takeSnapshot(w);
      fs.rmSync(path.join(w.repo, TWO));
      const before = modulesOf(w);
      const res = prove(w);
      assert.deepStrictEqual(modulesOf(w), before, 'the live node_modules is as it was');
      assert.strictEqual(field(res.out, 'tiny'), '55', `the copy has the live version: ${res.out}${res.err}`);
      assertRed(res);
      assertNoWorktree(w);
      cleanup(w.dir);
    });

    test(`${kind}, one file edited and one deleted, under --head: the copy has the edit, red, the live folder as it was`, () => {
      const w = mkModules({ tracked });
      w.write(INDEX, 'module.exports = 55;\n');
      fs.rmSync(path.join(w.repo, TWO));
      const before = modulesOf(w);
      const res = prove(w, [], ['--head']);
      assert.deepStrictEqual(modulesOf(w), before, 'the live node_modules is as it was');
      assert.strictEqual(field(res.out, 'tiny'), '55', `the copy has the live version: ${res.out}${res.err}`);
      assertRed(res);
      assertNoWorktree(w);
      cleanup(w.dir);
    });
  }

  test('untracked, a file of it named: exit 2 with the one line, never a verdict, the live folder whole', () => {
    const w = mkModules({ tracked: false });
    takeSnapshot(w);
    const before = modulesOf(w);
    const { code, out, err } = prove(w, [INDEX]);
    assert.deepStrictEqual(modulesOf(w), before, 'the live node_modules is as it was');
    assert.deepStrictEqual(lines(`${out}${err}`), [`red-proof: cannot name ${INDEX}: the copy links to the live folder there`]);
    assert.strictEqual(code, 2);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('untracked, a dependency\'s folder named: absent from the copy, so its loading fails, the live folder whole', () => {
    const w = mkModules({ tracked: false });
    takeSnapshot(w);
    const before = modulesOf(w);
    const { code, out, err } = prove(w, ['node_modules/tiny']);
    assert.deepStrictEqual(modulesOf(w), before, 'the live node_modules is as it was');
    assert.strictEqual(lines(`${out}${err}`).pop(), 'red-proof: not runnable: a module failed to load: tiny');
    assert.strictEqual(code, 2);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('tracked, the edited file named: absent from the copy, so its loading fails, the live folder whole', () => {
    const w = mkModules({ tracked: true });
    takeSnapshot(w);
    w.write(INDEX, 'module.exports = 55;\n');
    const before = modulesOf(w);
    const { code, out, err } = prove(w, [INDEX]);
    assert.deepStrictEqual(modulesOf(w), before, 'the live node_modules is as it was');
    assert.strictEqual(lines(`${out}${err}`).pop(), 'red-proof: not runnable: a module failed to load: tiny', 'the copy lacks it');
    assert.strictEqual(code, 2);
    assertNoWorktree(w);
    cleanup(w.dir);
  });
});

describe('red-proof: a folder that became a link to a place outside the repo', () => {
  test('committed as a folder, a link since the claim: red, the outside folder whole', () => {
    const w = mkWorld();
    w.write('shared/a.js', 'module.exports = 1;\n');
    w.git('add', '-A');
    w.git('commit', '-q', '-m', 'shared');
    takeSnapshot(w);
    const outside = path.join(w.dir, 'outside');
    fs.renameSync(path.join(w.repo, 'shared'), outside);
    fs.symlinkSync(outside, path.join(w.repo, 'shared'), 'junction');
    const before = treeOf(outside);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', TEST_OF(2));
    const res = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js']);
    assert.deepStrictEqual(treeOf(outside), before, 'the outside folder is as it was');
    assertRed(res);
    assertNoWorktree(w);
    cleanup(w.dir);
  });
});
