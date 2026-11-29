// Tests for a folder as a suite path in the kit's runner (packages/core/test/run.js):
// after `--` it names every suite under it by the bare run's rule, and a path git
// ignores runs when it is named, while a bare run still skips it.

const fs = require('fs');
const path = require('path');
const { describe, test, expect } = require('./lib/harness');
const { skipWithoutFileLink } = require('./lib/platform');
const { linesOf } = require('./lib/run-lists');
const { TOTALS } = require('./lib/core-repo');
const { SUITE, mkWorld } = require('./lib/runner-world');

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

const headingsOf = (output, name) => linesOf(output).filter((line) => line === `▶ ${name}`).length;

describe('run.js: a folder after --', () => {
  test('test/hooks runs the two suites under it, named from the start folder, and no other', () => {
    const w = mkWorld();
    w.write(HOOKS);
    const { code, output } = w.run(['test/hooks']);
    expect(code, `exit 0, got: ${output}`).toBe(0);
    for (const name of ['test/hooks/x.test.js', 'test/hooks/y.test.js']) {
      expect(linesOf(output), `the heading of ${name}, got: ${output}`).toContain(`▶ ${name}`);
    }
    expect(output.includes('other case'), `the suite elsewhere never ran, got: ${output}`).toBe(false);
    expect(counted(output, 2, 2), `the totals count the two, got: ${output}`).toBe(true);
  });

  test('test/hooks/ and test\\hooks run the same two suites', () => {
    for (const arg of ['test/hooks/', 'test\\hooks']) {
      const w = mkWorld();
      w.write(HOOKS);
      const { code, output } = w.run([arg]);
      expect(code, `${arg}: exit 0, got: ${output}`).toBe(0);
      expect(output.includes('x case') && output.includes('y case') && !output.includes('other case'), `${arg}: the two ran, got: ${output}`).toBe(true);
      expect(counted(output, 2, 2), `${arg}: the totals count the two, got: ${output}`).toBe(true);
    }
  });

  test('test/hooks and test/hooks/x.test.js together run x.test.js once', () => {
    const w = mkWorld();
    w.write(HOOKS);
    const { code, output } = w.run(['test/hooks', 'test/hooks/x.test.js']);
    expect(code, `exit 0, got: ${output}`).toBe(0);
    expect(headingsOf(output, 'test/hooks/x.test.js'), `one heading for x.test.js, got: ${output}`).toBe(1);
    expect(counted(output, 2, 2), `the totals count it once, got: ${output}`).toBe(true);
  });

  test('a folder that holds no suite exits 1 with No suite matches <arg>, and nothing runs', () => {
    const w = mkWorld();
    w.write({ ...HOOKS, 'test/empty/notes.md': 'no suite here\n' });
    const { code, output } = w.run(['test/other.test.js', 'test/empty']);
    expect(code, `exit 1, got: ${output}`).toBe(1);
    expect(linesOf(output).some((line) => line.endsWith('No suite matches test/empty')), `the line naming it, got: ${output}`).toBe(true);
    expect(!output.includes('▶') && !output.includes('other case'), `no suite ran, the named good one included, got: ${output}`).toBe(true);
  });

  test('a folder below the start folder that holds its own package.json and a suite exits 1 with No suite matches <arg>', () => {
    const w = mkWorld();
    w.write({ ...HOOKS, 'test/pkg/package.json': { name: 'pkg', private: true }, 'test/pkg/a.test.js': NEVER });
    const { code, output } = w.run(['test/pkg']);
    expect(code, `exit 1, got: ${output}`).toBe(1);
    expect(linesOf(output).some((line) => line.endsWith('No suite matches test/pkg')), `the line naming it, got: ${output}`).toBe(true);
    expect(output.includes('never read'), `the package's suite never ran, got: ${output}`).toBe(false);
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
    expect(code, `exit 0, got: ${output}`).toBe(0);
    expect(output.includes('never read'), `none of the three ran, got: ${output}`).toBe(false);
    expect(counted(output, 2, 2), `x and y ran, got: ${output}`).toBe(true);
  });

  test('.. names no suite: exit 1 with No suite matches .., and nothing runs; . runs every suite of the start folder', () => {
    const above = mkWorld();
    above.write(HOOKS);
    const up = above.run(['..']);
    expect(up.code, `..: exit 1, got: ${up.output}`).toBe(1);
    expect(linesOf(up.output).some((line) => line.endsWith('No suite matches ..')), `..: the line naming it, got: ${up.output}`).toBe(true);
    expect(up.output.includes('▶'), `..: no suite ran, got: ${up.output}`).toBe(false);
    const here = mkWorld();
    here.write(HOOKS);
    const all = here.run(['.']);
    expect(all.code, `.: exit 0, got: ${all.output}`).toBe(0);
    expect(counted(all.output, 3, 3), `.: all three ran, got: ${all.output}`).toBe(true);
  });
});

// A git work tree whose .gitignore holds out/: a passing out/a.test.js git ignores,
// and a passing test/b.test.js it does not.
const OUT = {
  '.gitignore': 'out/\n',
  'out/a.test.js': SUITE("test('a case', () => {});"),
  'test/b.test.js': SUITE("test('b case', () => {});"),
};

const ran = (output, name) => headingsOf(output, name) > 0;

describe('run.js: a git-ignored path after --', () => {
  test('out runs out/a.test.js and not test/b.test.js, exit 0', () => {
    const w = mkWorld();
    w.write(OUT);
    const { code, output } = w.run(['out']);
    expect(code, `exit 0, got: ${output}`).toBe(0);
    expect(ran(output, 'out/a.test.js'), `out/a.test.js ran, got: ${output}`).toBe(true);
    expect(ran(output, 'test/b.test.js'), `test/b.test.js never ran, got: ${output}`).toBe(false);
    expect(counted(output, 1, 1), `the totals count the one, got: ${output}`).toBe(true);
  });

  test('out/a.test.js runs that one suite, exit 0', () => {
    const w = mkWorld();
    w.write(OUT);
    const { code, output } = w.run(['out/a.test.js']);
    expect(code, `exit 0, got: ${output}`).toBe(0);
    expect(ran(output, 'out/a.test.js'), `out/a.test.js ran, got: ${output}`).toBe(true);
    expect(counted(output, 1, 1), `the totals count the one, got: ${output}`).toBe(true);
  });

  test('a bare run runs test/b.test.js and never out/a.test.js', () => {
    const w = mkWorld();
    w.write(OUT);
    const { code, output } = w.run([]);
    expect(code, `exit 0, got: ${output}`).toBe(0);
    expect(ran(output, 'test/b.test.js'), `test/b.test.js ran, got: ${output}`).toBe(true);
    expect(ran(output, 'out/a.test.js'), `out/a.test.js never ran, got: ${output}`).toBe(false);
  });

  test('. runs test/b.test.js and never out/a.test.js', () => {
    const w = mkWorld();
    w.write(OUT);
    const { code, output } = w.run(['.']);
    expect(code, `exit 0, got: ${output}`).toBe(0);
    expect(ran(output, 'test/b.test.js'), `test/b.test.js ran, got: ${output}`).toBe(true);
    expect(ran(output, 'out/a.test.js'), `out/a.test.js never ran, got: ${output}`).toBe(false);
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
    expect(code, `exit 0, got: ${output}`).toBe(0);
    expect(output.includes('never read'), `none of the four ran, got: ${output}`).toBe(false);
    expect(ran(output, 'out/a.test.js'), `out/a.test.js ran, got: ${output}`).toBe(true);
    expect(counted(output, 1, 1), `the totals count out/a.test.js alone, got: ${output}`).toBe(true);
  });

  test('out/deep, inside the ignored out/, runs out/deep/c.test.js alone', () => {
    const w = mkWorld();
    w.write({ ...OUT, 'out/deep/c.test.js': SUITE("test('c case', () => {});") });
    const { code, output } = w.run(['out/deep']);
    expect(code, `exit 0, got: ${output}`).toBe(0);
    expect(ran(output, 'out/deep/c.test.js'), `out/deep/c.test.js ran, got: ${output}`).toBe(true);
    expect(counted(output, 1, 1), `it ran alone, got: ${output}`).toBe(true);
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
    expect(wide.code, `test: exit 0, got: ${wide.output}`).toBe(0);
    expect(ran(wide.output, 'test/b.test.js'), `test: test/b.test.js ran, got: ${wide.output}`).toBe(true);
    expect(ran(wide.output, 'test/gen/d.test.js'), `test: test/gen/d.test.js never ran, got: ${wide.output}`).toBe(false);
    const named = mkWorld();
    named.write(files);
    const gen = named.run(['test/gen']);
    expect(gen.code, `test/gen: exit 0, got: ${gen.output}`).toBe(0);
    expect(ran(gen.output, 'test/gen/d.test.js'), `test/gen: test/gen/d.test.js ran, got: ${gen.output}`).toBe(true);
  });

  test('an ignored empty/ holding no suite exits 1 with No suite matches empty', () => {
    const w = mkWorld();
    w.write({ ...OUT, '.gitignore': 'out/\nempty/\n', 'empty/notes.md': 'no suite here\n' });
    const { code, output } = w.run(['empty']);
    expect(code, `exit 1, got: ${output}`).toBe(1);
    expect(linesOf(output).some((line) => line.endsWith('No suite matches empty')), `the line naming it, got: ${output}`).toBe(true);
  });

  test('out and out/a.test.js together run out/a.test.js once', () => {
    const w = mkWorld();
    w.write(OUT);
    const { code, output } = w.run(['out', 'out/a.test.js']);
    expect(code, `exit 0, got: ${output}`).toBe(0);
    expect(headingsOf(output, 'out/a.test.js'), `one heading for out/a.test.js, got: ${output}`).toBe(1);
    expect(counted(output, 1, 1), `the totals count it once, got: ${output}`).toBe(true);
  });

  // The wave suite marks its end late, so a serial suite run in the wave beside it finds no mark.
  test('out runs out/s.serial.test.js in the serial tail, after out/a.test.js', () => {
    const w = mkWorld();
    const MEET = "const fs = require('fs');\nconst path = require('path');\nconst done = path.join(__dirname, 'a.done');";
    w.write({
      ...OUT,
      'out/a.test.js': SUITE(`${MEET}
test('a case', async () => { await new Promise((resolve) => { setTimeout(resolve, 400); }); fs.writeFileSync(done, ''); });`),
      'out/s.serial.test.js': SUITE(`${MEET}
test('s case', () => { expect(fs.existsSync(done), 'out/a.test.js had not ended').toBe(true); });`),
    });
    const { code, output } = w.run(['out']);
    expect(code, `exit 0, so the serial suite saw out/a.test.js done, got: ${output}`).toBe(0);
    expect(ran(output, 'out/s.serial.test.js'), `out/s.serial.test.js ran, got: ${output}`).toBe(true);
  });

  // The runner never follows a symlinked folder, so a path through one names no suite.
  test('lnk/r.test.js through a symlinked folder exits 1 with No suite matches lnk/r.test.js and no stack', { skip: skipWithoutFileLink() }, () => {
    const w = mkWorld();
    w.write({ ...OUT, 'real/r.test.js': SUITE("test('r case', () => {});") });
    fs.symlinkSync(path.join(w.root, 'real'), path.join(w.root, 'lnk'), 'dir');
    const { code, output } = w.run(['lnk/r.test.js']);
    expect(code, `exit 1, got: ${output}`).toBe(1);
    expect(linesOf(output).some((line) => line.endsWith('No suite matches lnk/r.test.js')), `the line naming it, got: ${output}`).toBe(true);
    expect(linesOf(output).some((line) => /^\s+at /.test(line)), `no stack line, got: ${output}`).toBe(false);
  });

  test('from a start folder inside the ignored out/, i.test.js names no suite: exit 1 with No suite matches i.test.js', () => {
    const w = mkWorld();
    w.write({ ...OUT, 'out/inner/i.test.js': NEVER });
    const { code, output } = w.run(['i.test.js'], { cwd: 'out/inner' });
    expect(code, `exit 1, got: ${output}`).toBe(1);
    expect(linesOf(output).some((line) => line.endsWith('No suite matches i.test.js')), `the line naming it, got: ${output}`).toBe(true);
    expect(output.includes('never read'), `the suite never ran, got: ${output}`).toBe(false);
  });
});
