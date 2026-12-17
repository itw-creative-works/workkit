// Tests for a folder as a suite path in the kit's runner (packages/core/test/run.js):
// after `--` it names every suite under it by the bare run's rule, and a path git
// ignores runs when it is named, while a bare run still skips it; and the suite rule
// safety:proof-guard reads (suite-rule.js) takes exactly the suites the walk finds.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, findSuites } = require('./lib/harness');
const { skipWithoutFileLink } = require('./lib/platform');
const { relSlashed } = require('../workflow/lib/platform');
const { linesOf, headingsOf } = require('./lib/run-lists');
const { TOTALS } = require('./lib/core-repo');
const { SUITE, stamped, mkWorld } = require('./lib/runner-world');

// Whether the run's totals line reads `passed` passing cases across `suites` suites.
const counted = (output, passed, suites) => linesOf(output).some((line) => TOTALS(passed, suites).test(line));

// Two suites under test/hooks and one elsewhere, each case named for its file.
const HOOKS = {
  'test/hooks/x.test.js': SUITE("test('x case', () => {});"),
  'test/hooks/y.test.js': SUITE("test('y case', () => {});"),
  'test/other.test.js': SUITE("test('other case', () => {});"),
};

// A suite no rule may read: it fails the run if it ever does.
const NEVER = SUITE("test('never read', () => { throw new Error('must not run'); });");

describe('run.js: a folder after --', () => {
  test('test/hooks runs the two suites under it, named from the start folder, and no other', () => {
    const w = mkWorld();
    w.write(HOOKS);
    const { code, output } = w.run(['test/hooks']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    for (const name of ['test/hooks/x.test.js', 'test/hooks/y.test.js']) {
      assert.ok(linesOf(output).includes(`▶ ${name}`), `the heading of ${name}, got: ${output}`);
    }
    assert.strictEqual(output.includes('other case'), false, `the suite elsewhere never ran, got: ${output}`);
    assert.strictEqual(counted(output, 2, 2), true, `the totals count the two, got: ${output}`);
  });

  test('test/hooks/ and test\\hooks run the same two suites', () => {
    for (const arg of ['test/hooks/', 'test\\hooks']) {
      const w = mkWorld();
      w.write(HOOKS);
      const { code, output } = w.run([arg]);
      assert.strictEqual(code, 0, `${arg}: exit 0, got: ${output}`);
      assert.ok(output.includes('x case'), `${arg}: x ran, got: ${output}`);
      assert.ok(output.includes('y case'), `${arg}: y ran, got: ${output}`);
      assert.ok(!output.includes('other case'), `${arg}: the other did not, got: ${output}`);
      assert.strictEqual(counted(output, 2, 2), true, `${arg}: the totals count the two, got: ${output}`);
    }
  });

  test('test/hooks/x.test.js named twice runs once', () => {
    const w = mkWorld();
    w.write(HOOKS);
    const { code, output } = w.run(['test/hooks/x.test.js', 'test/hooks/x.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(headingsOf(output).filter((name) => name === 'test/hooks/x.test.js').length, 1, `one heading for x.test.js, got: ${output}`);
    assert.strictEqual(counted(output, 1, 1), true, `the totals count it once, got: ${output}`);
  });

  test('a folder that holds no suite exits 1 with No suite matches <arg>, and nothing runs', () => {
    const w = mkWorld();
    w.write({ ...HOOKS, 'test/empty/notes.md': 'no suite here\n' });
    const { code, output } = w.run(['test/other.test.js', 'test/empty']);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.match(output, /No suite matches test\/empty$/m, `the line naming it, got: ${output}`);
    assert.ok(!output.includes('▶'), `no suite heading, got: ${output}`);
    assert.ok(!output.includes('other case'), `the named good one did not run, got: ${output}`);
  });

  test('a folder below the start folder that holds its own package.json and a suite exits 1 with No suite matches <arg>', () => {
    const w = mkWorld();
    w.write({ ...HOOKS, 'test/pkg/package.json': { name: 'pkg', private: true }, 'test/pkg/a.test.js': NEVER });
    const { code, output } = w.run(['test/pkg']);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.strictEqual(linesOf(output).some((line) => line.endsWith('No suite matches test/pkg')), true, `the line naming it, got: ${output}`);
    assert.strictEqual(output.includes('never read'), false, `the package's suite never ran, got: ${output}`);
  });

  test('a named folder runs its suites but none under _fixtures/, a git-ignored dist/ or a nested package', () => {
    const w = mkWorld();
    w.write({
      ...HOOKS,
      '.gitignore': 'test/hooks/dist/\n',
      'test/hooks/_fixtures/a.test.js': NEVER,
      'test/hooks/dist/b.test.js': NEVER,
      'test/hooks/nested/package.json': { name: 'nested', private: true },
      'test/hooks/nested/c.test.js': NEVER,
    });
    const { code, output } = w.run(['test/hooks']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(output.includes('never read'), false, `none of the three ran, got: ${output}`);
    assert.strictEqual(counted(output, 2, 2), true, `x and y ran, got: ${output}`);
  });

  test('.. names no suite: exit 1 with No suite matches .., and nothing runs; . runs every suite of the start folder', () => {
    const above = mkWorld();
    above.write(HOOKS);
    const up = above.run(['..']);
    assert.strictEqual(up.code, 1, `..: exit 1, got: ${up.output}`);
    assert.strictEqual(linesOf(up.output).some((line) => line.endsWith('No suite matches ..')), true, `..: the line naming it, got: ${up.output}`);
    assert.strictEqual(up.output.includes('▶'), false, `..: no suite ran, got: ${up.output}`);
    const here = mkWorld();
    here.write(HOOKS);
    const all = here.run(['.']);
    assert.strictEqual(all.code, 0, `.: exit 0, got: ${all.output}`);
    assert.strictEqual(counted(all.output, 3, 3), true, `.: all three ran, got: ${all.output}`);
  });
});

describe('suite-rule.js: the rule the walk and safety:proof-guard share', () => {
  test('over suites, _x/, .hid/, node_modules/, a .ts test and a nested package, isSuitePath with the packageFolders read takes exactly what findSuites finds', () => {
    const w = mkWorld();
    w.write({
      ...HOOKS,
      'test/b.test.mjs': NEVER,
      'test/c.test.cjs': NEVER,
      'test/helpers.js': 'module.exports = {};\n',
      'test/_x/d.test.js': NEVER,
      'test/.hid/e.test.js': NEVER,
      'node_modules/f.test.js': NEVER,
      'test/node_modules/g.test.js': NEVER,
      'test/h.test.ts': NEVER,
      'test/pkg/package.json': { name: 'pkg', private: true },
      'test/pkg/i.test.js': NEVER,
    });
    const { isSuitePath, packageFolders } = require('../packages/core/test/lib/suite-rule');
    const files = fs.readdirSync(w.root, { recursive: true }).map((rel) => path.join(w.root, rel))
      .filter((file) => fs.statSync(file).isFile()).map((file) => relSlashed(w.root, file));
    // The guard's form: the rule, then a package.json read in each of packageFolders.
    const nested = (rel) => packageFolders(rel).some((folder) => fs.existsSync(path.join(w.root, folder, 'package.json')));
    const taken = files.filter((rel) => isSuitePath(rel) && !nested(rel)).sort();
    const found = findSuites(w.root).map((file) => relSlashed(w.root, file)).sort();
    assert.deepStrictEqual(found, ['test/b.test.mjs', 'test/c.test.cjs', 'test/hooks/x.test.js', 'test/hooks/y.test.js', 'test/other.test.js'], 'the walk finds the five suites');
    assert.deepStrictEqual(taken, found, 'the rule takes what the walk finds, no more and no less');
  });
});

// A git work tree whose .gitignore holds out/: a passing out/a.test.js git ignores,
// and a passing test/b.test.js it does not.
const OUT = {
  '.gitignore': 'out/\n',
  'out/a.test.js': SUITE("test('a case', () => {});"),
  'test/b.test.js': SUITE("test('b case', () => {});"),
};

const ran = (output, name) => headingsOf(output).includes(name);

describe('run.js: a git-ignored path after --', () => {
  test('out runs out/a.test.js and not test/b.test.js, exit 0', () => {
    const w = mkWorld();
    w.write(OUT);
    const { code, output } = w.run(['out']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(ran(output, 'out/a.test.js'), true, `out/a.test.js ran, got: ${output}`);
    assert.strictEqual(ran(output, 'test/b.test.js'), false, `test/b.test.js never ran, got: ${output}`);
    assert.strictEqual(counted(output, 1, 1), true, `the totals count the one, got: ${output}`);
  });

  test('out/a.test.js runs that one suite, exit 0', () => {
    const w = mkWorld();
    w.write(OUT);
    const { code, output } = w.run(['out/a.test.js']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(ran(output, 'out/a.test.js'), true, `out/a.test.js ran, got: ${output}`);
    assert.strictEqual(counted(output, 1, 1), true, `the totals count the one, got: ${output}`);
  });

  test('a bare run runs test/b.test.js and never out/a.test.js', () => {
    const w = mkWorld();
    w.write(OUT);
    const { code, output } = w.run([]);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(ran(output, 'test/b.test.js'), true, `test/b.test.js ran, got: ${output}`);
    assert.strictEqual(ran(output, 'out/a.test.js'), false, `out/a.test.js never ran, got: ${output}`);
  });

  test('. runs test/b.test.js and never out/a.test.js', () => {
    const w = mkWorld();
    w.write(OUT);
    const { code, output } = w.run(['.']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(ran(output, 'test/b.test.js'), true, `test/b.test.js ran, got: ${output}`);
    assert.strictEqual(ran(output, 'out/a.test.js'), false, `out/a.test.js never ran, got: ${output}`);
  });

  test('out runs none under out/node_modules, out/_skip, out/.hid or the nested package out/pkg, and runs out/a.test.js', () => {
    const w = mkWorld();
    w.write({
      ...OUT,
      'out/node_modules/x.test.js': NEVER,
      'out/_skip/y.test.js': NEVER,
      'out/.hid/z.test.js': NEVER,
      'out/pkg/package.json': { name: 'pkg', private: true },
      'out/pkg/w.test.js': NEVER,
    });
    const { code, output } = w.run(['out']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(output.includes('never read'), false, `none of the four ran, got: ${output}`);
    assert.strictEqual(ran(output, 'out/a.test.js'), true, `out/a.test.js ran, got: ${output}`);
    assert.strictEqual(counted(output, 1, 1), true, `the totals count out/a.test.js alone, got: ${output}`);
  });

  test('out/deep, inside the ignored out/, runs out/deep/c.test.js alone', () => {
    const w = mkWorld();
    w.write({ ...OUT, 'out/deep/c.test.js': SUITE("test('c case', () => {});") });
    const { code, output } = w.run(['out/deep']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(ran(output, 'out/deep/c.test.js'), true, `out/deep/c.test.js ran, got: ${output}`);
    assert.strictEqual(counted(output, 1, 1), true, `it ran alone, got: ${output}`);
  });

  test('test skips the ignored test/gen/d.test.js under it; test/gen runs it', () => {
    const files = {
      ...OUT,
      '.gitignore': 'out/\ntest/gen/\n',
      'test/gen/d.test.js': SUITE("test('d case', () => {});"),
    };
    const parent = mkWorld();
    parent.write(files);
    const wide = parent.run(['test']);
    assert.strictEqual(wide.code, 0, `test: exit 0, got: ${wide.output}`);
    assert.strictEqual(ran(wide.output, 'test/b.test.js'), true, `test: test/b.test.js ran, got: ${wide.output}`);
    assert.strictEqual(ran(wide.output, 'test/gen/d.test.js'), false, `test: test/gen/d.test.js never ran, got: ${wide.output}`);
    const named = mkWorld();
    named.write(files);
    const gen = named.run(['test/gen']);
    assert.strictEqual(gen.code, 0, `test/gen: exit 0, got: ${gen.output}`);
    assert.strictEqual(ran(gen.output, 'test/gen/d.test.js'), true, `test/gen: test/gen/d.test.js ran, got: ${gen.output}`);
  });

  test('an ignored empty/ holding no suite exits 1 with No suite matches empty', () => {
    const w = mkWorld();
    w.write({ ...OUT, '.gitignore': 'out/\nempty/\n', 'empty/notes.md': 'no suite here\n' });
    const { code, output } = w.run(['empty']);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.strictEqual(linesOf(output).some((line) => line.endsWith('No suite matches empty')), true, `the line naming it, got: ${output}`);
  });

  // The wave suite watches its span for the serial suite's start, so a serial suite run in the
  // wave beside it fails the wave.
  test('out runs out/s.serial.test.js in the serial tail, after out/a.test.js', () => {
    const w = mkWorld();
    w.write({ ...OUT, 'out/a.test.js': stamped('a', ['s']), 'out/s.serial.test.js': stamped('s') });
    const { code, output } = w.run(['out']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.strictEqual(w.read('stamps.txt'), 'start a\nend a\nstart s\nend s\n', `out/a.test.js's span, then the serial one's, got: ${output}`);
    assert.strictEqual(ran(output, 'out/s.serial.test.js'), true, `out/s.serial.test.js ran, got: ${output}`);
  });

  // The runner never follows a symlinked folder, so a path through one names no suite.
  test('lnk/r.test.js through a symlinked folder exits 1 with No suite matches lnk/r.test.js and no stack', { skip: skipWithoutFileLink() }, () => {
    const w = mkWorld();
    w.write({ ...OUT, 'real/r.test.js': SUITE("test('r case', () => {});") });
    fs.symlinkSync(path.join(w.root, 'real'), path.join(w.root, 'lnk'), 'dir');
    const { code, output } = w.run(['lnk/r.test.js']);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.strictEqual(linesOf(output).some((line) => line.endsWith('No suite matches lnk/r.test.js')), true, `the line naming it, got: ${output}`);
    assert.doesNotMatch(output, /^\s+at /m, `no stack line, got: ${output}`);
  });

  test('from a start folder inside the ignored out/, i.test.js names no suite: exit 1 with No suite matches i.test.js', () => {
    const w = mkWorld();
    w.write({ ...OUT, 'out/inner/i.test.js': NEVER });
    const { code, output } = w.run(['i.test.js'], { cwd: 'out/inner' });
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.strictEqual(linesOf(output).some((line) => line.endsWith('No suite matches i.test.js')), true, `the line naming it, got: ${output}`);
    assert.strictEqual(output.includes('never read'), false, `the suite never ran, got: ${output}`);
  });
});
