// Tests for workflow/proof/red.js's late-claim line and its --head flag: a green
// over a snapshot taken on a tree that already held changes to a named path says
// so before the verdict, and --head proves red against HEAD with no snapshot read.
// Every case is a real throwaway git repo, its snapshot made by hand in the
// claim's layout where one is needed; nothing is stubbed.

const fs = require('fs');
const path = require('path');
const { describe, test, expect } = require('../lib/harness');
const { IS_WINDOWS, gitPath } = require('../lib/platform');
const { takeSnapshot, snapshotDir } = require('../lib/red-snapshot');
const { homeOf } = require('../lib/workflow-home');
const {
  mkWorld, runScript, TEST_OF, LIVE_TEST_OF, lines, field, cleanup, assertNoWorktree, liveState, assertRestored,
} = require('../lib/red-proof-world');

const HELD_AT_TAKE = (paths) => `red-proof: the snapshot was taken on a tree that already held changes to ${paths}, so it may hold the build; --head proves red against the last commit`;
const GREEN = (paths) => `red-proof: green: the tests pass without ${paths}`;

/** A world whose snapshot was taken while src/x.js already held the edit (exports 2) and the test needing it. */
const lateClaim = () => {
  const w = mkWorld();
  w.write('src/x.js', 'module.exports = 2;\n');
  w.write('tests/x.test.js', TEST_OF(2));
  takeSnapshot(w);
  return w;
};

describe('proof red: a green over a snapshot that already held the named paths', () => {
  test('a named file changed at the take: green, exit 1, the late-claim line right before the verdict', () => {
    const w = lateClaim();
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js']);
    expect(code, `exit 1: ${out}${err}`).toBe(1);
    expect(lines(out).slice(-2), `the last two stdout lines: ${out}`).toEqual([HELD_AT_TAKE('src/x.js'), GREEN('src/x.js')]);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('two named files, only one changed at the take: the line names that one alone', () => {
    const w = lateClaim();
    w.write('src/y.js', 'module.exports = 20;\n');
    const { code, out, err } = runScript(w, ['src/x.js', 'src/y.js', '--', 'node', 'tests/x.test.js']);
    expect(code, `exit 1: ${out}${err}`).toBe(1);
    expect(lines(out).slice(-2), `the last two stdout lines: ${out}`).toEqual([HELD_AT_TAKE('src/x.js'), GREEN('src/x.js src/y.js')]);
    cleanup(w.dir);
  });

  test('a named folder holding a file changed at the take: the line names the folder as given', () => {
    const w = lateClaim();
    const { code, out, err } = runScript(w, ['src', '--', 'node', 'tests/x.test.js']);
    expect(code, `exit 1: ${out}${err}`).toBe(1);
    expect(lines(out).slice(-2), `the last two stdout lines: ${out}`).toEqual([HELD_AT_TAKE('src'), GREEN('src')]);
    cleanup(w.dir);
  });

  test('--live over that snapshot: the line before the green verdict, the live file back byte for byte', () => {
    const w = lateClaim();
    w.write('src/x.js', 'module.exports = 3;\n');
    const before = liveState(w, 'src/x.js');
    const { code, out, err } = runScript(w, ['--live', 'src/x.js', '--', 'node', 'tests/x.test.js']);
    expect(code, `exit 1: ${out}${err}`).toBe(1);
    expect(lines(out).slice(-2), `the last two stdout lines: ${out}`).toEqual([HELD_AT_TAKE('src/x.js'), GREEN('src/x.js')]);
    assertRestored(w, 'src/x.js', before);
    cleanup(w.dir);
  });

  test('a red over a snapshot that already held the named file: red, exit 0, no late-claim line', () => {
    const w = lateClaim();
    w.write('src/x.js', 'module.exports = 3;\n');
    w.write('tests/x.test.js', TEST_OF(3));
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js']);
    expect(err.includes('x is 2'), `the snapshot's src/x.js ran in the copy: ${err}`).toBeTruthy();
    expect(code, `exit 0: ${out}${err}`).toBe(0);
    expect(lines(out).pop(), `the last stdout line: ${out}`).toBe('red-proof: red');
    expect(lines(out).some((l) => l.includes('the snapshot was taken on a tree that already held changes')), `no late-claim line: ${out}`).toBe(false);
    assertNoWorktree(w);
    cleanup(w.dir);
  });
});

describe('proof red: a snapshot whose paths cannot be read', () => {
  /** A late-claim world whose snapshot lost its `paths` file, and that snapshot's folder. */
  const noPaths = () => {
    const w = lateClaim();
    const snap = snapshotDir(homeOf(w), w.repo);
    fs.rmSync(path.join(snap, 'paths'));
    return { w, snap };
  };

  test('the copy mode: exit 2 with the no-record line whole, no verdict, nothing left', () => {
    const { w, snap } = noPaths();
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js']);
    expect(code, `exit 2: ${out}${err}`).toBe(2);
    expect(lines(err), `the one stderr line: ${err}`).toEqual([`red-proof: the snapshot at ${gitPath(snap)} records no head or no paths`]);
    expect(out, 'nothing on stdout, no verdict').toBe('');
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('--live: exit 2 with the no-record line whole, no verdict, nothing left, the live file unchanged', () => {
    const { w, snap } = noPaths();
    w.write('src/x.js', 'module.exports = 3;\n');
    const before = liveState(w, 'src/x.js');
    const { code, out, err } = runScript(w, ['--live', 'src/x.js', '--', 'node', 'tests/x.test.js']);
    expect(code, `exit 2: ${out}${err}`).toBe(2);
    expect(lines(err), `the one stderr line: ${err}`).toEqual([`red-proof: the snapshot at ${gitPath(snap)} records no head or no paths`]);
    expect(out, 'nothing on stdout, no verdict').toBe('');
    assertNoWorktree(w);
    assertRestored(w, 'src/x.js', before);
    cleanup(w.dir);
  });
});

describe('proof red --head: the copy', () => {
  test('a snapshot holding the edit: the copy holds HEAD\'s file, red, exit 0, the shared tree as it was, nothing left', () => {
    const w = lateClaim();
    const status = w.git('status', '--short');
    const { code, out, err } = runScript(w, ['--head', 'src/x.js', '--', 'node', 'tests/x.test.js']);
    expect(err.includes('x is 1'), `HEAD's src/x.js ran in the copy: ${err}`).toBeTruthy();
    expect(code, `exit 0: ${out}${err}`).toBe(0);
    expect(lines(out).pop(), `the last stdout line: ${out}`).toBe('red-proof: red');
    expect(w.git('status', '--short'), 'git status --short is unchanged').toBe(status);
    expect(fs.readFileSync(path.join(w.repo, 'src', 'x.js'), 'utf8'), 'the live edit is still there').toBe('module.exports = 2;\n');
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a repo with no snapshot: red, exit 0, never the no-snapshot stop', () => {
    const w = mkWorld();
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', TEST_OF(2));
    const { code, out, err } = runScript(w, ['--head', 'src/x.js', '--', 'node', 'tests/x.test.js']);
    expect(!err.includes('no snapshot'), `never the no-snapshot stop: ${err}`).toBeTruthy();
    expect(code, `exit 0: ${out}${err}`).toBe(0);
    expect(lines(out).pop(), `the last stdout line: ${out}`).toBe('red-proof: red');
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a named file HEAD lacks, though the snapshot holds it: absent in the copy, red, exit 0', () => {
    const w = mkWorld();
    w.write('src/new.js', 'module.exports = 3;\n');
    w.write('tests/x.test.js', "console.log('new', require('fs').existsSync('src/new.js'));\nif (require('../src/new') !== 3) throw new Error('new');\n");
    takeSnapshot(w);
    const { code, out, err } = runScript(w, ['--head', 'src/new.js', '--', 'node', 'tests/x.test.js']);
    expect(field(out, 'new'), `src/new.js is absent in the copy: ${out}${err}`).toBe('false');
    expect(code, `exit 0: ${out}${err}`).toBe(0);
    expect(lines(out).pop(), `the last stdout line: ${out}`).toBe('red-proof: red');
    expect(fs.existsSync(path.join(w.repo, 'src', 'new.js')), 'the shared tree keeps it').toBe(true);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a named folder: HEAD\'s files under it, a new file HEAD lacks absent, red, exit 0', () => {
    const w = mkWorld();
    w.write('src/extra.js', 'module.exports = 5;\n');
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('src/y.js', 'module.exports = 20;\n');
    const check = "console.log('extra', require('fs').existsSync('src/extra.js'));"
      + " const x = require('./src/x'); console.log('pair', x, require('./src/y')); process.exit(x === 2 ? 0 : 1);";
    const { code, out, err } = runScript(w, ['--head', 'src', '--', 'node', '-e', check]);
    expect(field(out, 'extra'), `the new file is absent in the copy: ${out}${err}`).toBe('false');
    expect(field(out, 'pair'), `HEAD's files under src: ${out}${err}`).toBe('1 10');
    expect(code, `exit 0: ${out}${err}`).toBe(0);
    expect(lines(out).pop(), `the last stdout line: ${out}`).toBe('red-proof: red');
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('an edited file and an untracked test, not named, and a gitignored .env: all live in the copy', () => {
    const w = mkWorld();
    w.write('.gitignore', 'node_modules/\n.env\n');
    w.git('commit', '-q', '-am', 'ignore .env');
    w.write('.env', 'KEY="live-env"\n');
    w.write('src/y.js', 'module.exports = 20;\n');
    w.write('tests/y.test.js', "console.log('y test');\n");
    const check = "const fs = require('fs'); console.log('y', require('./src/y'));"
      + " console.log('test', JSON.stringify(fs.readFileSync('tests/y.test.js', 'utf8')));"
      + " console.log('env', JSON.stringify(fs.readFileSync('.env', 'utf8')));";
    const { code, out, err } = runScript(w, ['--head', 'src/x.js', '--', 'node', '-e', check]);
    expect(field(out, 'y'), `the live src/y.js: ${out}${err}`).toBe('20');
    expect(field(out, 'test'), `the untracked test file: ${out}${err}`).toBe(JSON.stringify("console.log('y test');\n"));
    expect(field(out, 'env'), `the gitignored .env: ${out}${err}`).toBe(JSON.stringify('KEY="live-env"\n'));
    expect(code, `exit 1, the check passed: ${out}${err}`).toBe(1);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a green --head run over a snapshot whose paths hold the named file: the verdict, no late-claim line', () => {
    const w = mkWorld();
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', "require('../src/x');\nconsole.log('always fine');\n");
    takeSnapshot(w);
    const { code, out, err } = runScript(w, ['--head', 'src/x.js', '--', 'node', 'tests/x.test.js']);
    expect(code, `exit 1: ${out}${err}`).toBe(1);
    expect(lines(out).pop(), `the last stdout line: ${out}`).toBe(GREEN('src/x.js'));
    expect(!out.includes('red-proof: the snapshot was taken'), `no late-claim line: ${out}`).toBeTruthy();
    assertNoWorktree(w);
    cleanup(w.dir);
  });
});

describe('proof red --live --head', () => {
  /** A --live and --head run in `flags`' order on an edited src/x.js and a test needing it, no snapshot: HEAD's file live for the run, red, all back after. */
  const assertLiveHead = (flags) => {
    const w = mkWorld();
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', LIVE_TEST_OF(2));
    const before = liveState(w, 'src/x.js');
    const { code, out, err } = runScript(w, [...flags, 'src/x.js', '--', 'node', 'tests/x.test.js']);
    expect(field(out, 'cwd'), `the command ran in the live tree: ${out}${err}`).toBe(fs.realpathSync(w.repo));
    expect(err.includes('x is 1'), `HEAD's src/x.js was live for the run: ${err}`).toBeTruthy();
    expect(code, `exit 0: ${out}${err}`).toBe(0);
    expect(lines(out).pop(), `the last stdout line: ${out}`).toBe('red-proof: red');
    assertRestored(w, 'src/x.js', before);
    assertNoWorktree(w);
    cleanup(w.dir);
  };

  test('--live --head on an edited file: HEAD\'s version live for the run, red, exit 0, the file, status and worktrees back', () => {
    assertLiveHead(['--live', '--head']);
  });

  test('--head --live, the flags in the other order: the same run', () => {
    assertLiveHead(['--head', '--live']);
  });

  test('--live --head naming a file HEAD lacks: absent from the live tree for the run, back after', () => {
    const w = mkWorld();
    w.write('src/new.js', 'module.exports = 3;\n');
    const before = liveState(w, 'src/new.js');
    const check = "console.log('new', require('fs').existsSync('src/new.js'));";
    const { code, out, err } = runScript(w, ['--live', '--head', 'src/new.js', '--', 'node', '-e', check]);
    expect(field(out, 'new'), `the command saw it absent: ${out}${err}`).toBe('false');
    expect(code, `exit 1: ${out}${err}`).toBe(1);
    assertRestored(w, 'src/new.js', before);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('--live --head refusals, the repo root and a folder holding node_modules: exit 2 with each line, nothing left, the live tree unchanged', () => {
    const w = mkWorld();
    w.write('pkg/package.json', '{ "name": "pkg" }\n');
    w.write('pkg/node_modules/dep/index.js', 'module.exports = 7;\n');
    w.write('src/x.js', 'module.exports = 2;\n');
    const refusals = [
      ['.', 'src/x.js', 'red-proof: --live cannot swap the repo root; name the source paths'],
      ['pkg', 'pkg/package.json', 'red-proof: --live cannot name a folder holding node_modules: pkg; name the files instead'],
    ];
    for (const [named, rel, line] of refusals) {
      const before = liveState(w, rel);
      const { code, out, err } = runScript(w, ['--live', '--head', named, '--', 'node', 'tests/x.test.js']);
      expect(code, `exit 2 for ${named}: ${out}${err}`).toBe(2);
      expect(lines(err), `the one stderr line for ${named}: ${err}`).toEqual([line]);
      expect(out, `nothing on stdout for ${named}, no verdict`).toBe('');
      assertNoWorktree(w);
      assertRestored(w, rel, before);
    }
    expect(fs.readFileSync(path.join(w.repo, 'pkg', 'node_modules', 'dep', 'index.js'), 'utf8'), 'the live node_modules is intact').toBe('module.exports = 7;\n');
    cleanup(w.dir);
  });

  test('--live --head naming the folder the caller stands in, HEAD lacking it: exit 2 with the HEAD\'s line, the folder back', {
    skip: IS_WINDOWS && 'Windows cannot move a folder a process stands in',
  }, () => {
    const w = mkWorld();
    w.write('src/new/a.js', 'module.exports = 4;\n');
    const here = path.join(w.repo, 'src', 'new');
    const before = liveState(w, 'src/new/a.js');
    const { code, out, err } = runScript(w, ['--live', '--head', '.', '--', 'node', '-e', '0'], here);
    expect(code, `exit 2: ${out}${err}`).toBe(2);
    expect(lines(err), `the one stderr line: ${err}`)
      .toEqual([`red-proof: could not enter ${gitPath(fs.realpathSync(here))} with HEAD's paths in place`]);
    expect(out, 'nothing on stdout, no verdict').toBe('');
    assertNoWorktree(w);
    assertRestored(w, 'src/new/a.js', before);
    cleanup(w.dir);
  });
});

describe('proof red --head: usage', () => {
  test('--head with no path before --: exit 2 with the usage line naming --head', () => {
    const w = mkWorld();
    const { code, out, err } = runScript(w, ['--head', '--', 'node', 't.js']);
    expect(code, `exit 2: ${out}${err}`).toBe(2);
    expect(out, 'nothing on stdout').toBe('');
    expect(lines(err), `the one stderr line: ${err}`)
      .toEqual(['red-proof: no path before -- (usage: workkit proof red [--live] [--head] <path>... -- <command>...)']);
    cleanup(w.dir);
  });
});
