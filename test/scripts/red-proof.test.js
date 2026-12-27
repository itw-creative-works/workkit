// Tests for workflow/proof/red.js (`workkit proof red`): the tests run in a copy
// built from the repo's snapshot, where the named source paths are as the
// snapshot holds them and every other change since is live; with --live they run
// in the live tree, the named paths swapped for the run. Every case is a real
// throwaway git repo whose snapshot is made by hand in the claim's layout, in a
// home and a TMPDIR of its own, so the run folder the script makes under the
// home's `.cache/workkit/proof` is seen to go; nothing is stubbed.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, SPAWN_TIMEOUT, alive, pidIn,
} = require('../lib/harness');
const {
  RUN_JS, jsPath, gitPath, joinPath, spawn, skipWithoutModes, skipWithoutCaughtSignal, nodeTempEnv,
} = require('../lib/platform');
const { mkRepo } = require('../lib/git-repo');
const { CORE, copyPackedCore, skipWithoutNpm } = require('../lib/core-repo');
const { coreBin } = require('../lib/workkit-bin');
const { linesOf } = require('../lib/run-lists');
const { treeOf, takeSnapshot } = require('../lib/red-snapshot');
const {
  homeOf, proofBase, runFolders, proofEmptied, stuckRun, unlockRuns, plantRun, daysAgo, homeBlocked,
} = require('../lib/workflow-home');
const { kitUnder } = require('../lib/kit-under');
const { followingRemoval } = require('../lib/link-follow');
const {
  SCRIPT, FOR_NODE, mkWorld, runScript, TEST_OF, LIVE_TEST_OF, lines, field, cleanup, assertNoWorktree, liveState, assertRestored,
} = require('../lib/red-proof-world');

// The kit's own runner, the one that writes the summary file a proof run reads.
const RUNNER = path.join(__dirname, '..', '..', 'packages', 'core', 'test', 'run.js');
const NO_SNAPSHOT = 'red-proof: not runnable: no snapshot for this repo (the claim to status:building takes it); --head proves red against the last commit';

// The same check as one node:test case, so `node --test` prints its summary.
const NODE_TEST_OF = (value) => [
  "const test = require('node:test');",
  "const x = require('../src/x');",
  `test('x', () => { if (x !== ${value}) throw new Error('x is ' + x); });`,
  '',
].join('\n');

// node's whole tap summary block for one passing test, in node's order.
const TAP_BLOCK = ['# tests 1', '# suites 0', '# pass 1', '# fail 0', '# cancelled 0', '# skipped 0', '# todo 0', '# duration_ms 1'];

// A person's wrapper command around the suite, as a node: `body` runs with `go(cmd, args)`,
// which runs a program to its end and answers its exit code. Its arguments follow the command.
const WRAPPER = (body) => ['node', '-e', [
  `const go = (cmd, args) => require(${JSON.stringify(RUN_JS)}).spawnSync(cmd, args, { stdio: 'inherit' }).status;`,
  body,
].join('\n')];

// A test file's opening lines printing each of `texts` to stdout as it stands.
const PRINTS = (texts) => texts.map((t) => `console.log(${JSON.stringify(t)});\n`).join('');

// Prints where `@scope/a` resolved and the root of the tree this file sits in,
// then asserts the package's value.
const WS_TEST_OF = (value) => [
  "const fs = require('fs'), path = require('path');",
  "console.log('resolved', require.resolve('@scope/a'));",
  "console.log('root', fs.realpathSync(path.join(__dirname, '..')));",
  "const a = require('@scope/a');",
  `if (a !== ${value}) throw new Error('a is ' + a);`,
  '',
].join('\n');

/** Link each named workspace package under `node_modules/@scope`, relatively, as npm does. */
const linkPackages = (w, ...names) => {
  fs.mkdirSync(path.join(w.repo, 'node_modules', '@scope'), { recursive: true });
  for (const name of names) {
    fs.symlinkSync(path.join('..', '..', 'packages', name), path.join(w.repo, 'node_modules', '@scope', name), 'dir');
  }
};

const ROOT_WS = `${JSON.stringify({ name: 'root', private: true, workspaces: ['packages/*'] })}\n`;

/**
 * A scratch workspaces repo: a root package.json with `workspaces`, the package
 * `packages/a` (exports 1) behind the relative link `node_modules/@scope/a`, and
 * `packages/a/node_modules/dep` (exports 7). Both node_modules are ignored.
 */
const mkWorkspaces = () => {
  const w = mkRepo('red-proof-ws-', {
    'package.json': ROOT_WS,
    '.gitignore': 'node_modules/\n',
    'packages/a/package.json': `${JSON.stringify({ name: '@scope/a', main: 'index.js' })}\n`,
    'packages/a/index.js': 'module.exports = 1;\n',
    'packages/a/dep.test.js': "console.log('dep', require('dep'), require.resolve('dep'));\n",
    'tests/a.test.js': WS_TEST_OF(1),
  }, undefined, FOR_NODE);
  linkPackages(w, 'a');
  w.write('packages/a/node_modules/dep/index.js', 'module.exports = 7;\n');
  return w;
};

/**
 * A scratch workspaces repo whose package `packages/a` (`@scope/a`, exports 1)
 * maps each subpath through its `exports` map, `./*` to `./src/*.js`, behind the
 * relative link `node_modules/@scope/a`.
 */
const mkExports = () => {
  const w = mkRepo('red-proof-exports-', {
    'package.json': ROOT_WS,
    '.gitignore': 'node_modules/\n',
    'packages/a/package.json': `${JSON.stringify({ name: '@scope/a', exports: { '.': './index.js', './*': './src/*.js' } })}\n`,
    'packages/a/index.js': 'module.exports = 1;\n',
  }, undefined, FOR_NODE);
  linkPackages(w, 'a');
  return w;
};

// A test loading `spec` and asserting it exports 3.
const LOADS = (spec) => `if (require(${JSON.stringify(spec)}) !== 3) throw new Error('not 3');\n`;

// A test loading `src/<file>` through a link to its src/ in a scratch folder of
// its own, the folder removed before the test ends, and asserting it exports 3.
const LINKED_LOADS = (file) => [
  "const fs = require('fs'), os = require('os'), path = require('path');",
  "const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'link-'));",
  "fs.symlinkSync(path.join(__dirname, '..', 'src'), path.join(scratch, 'src'), 'junction');",
  `try { if (require(path.join(scratch, 'src', ${JSON.stringify(file)})) !== 3) throw new Error('not 3'); }`,
  'finally { fs.rmSync(scratch, { recursive: true, force: true }); }',
  '',
].join('\n');

// A test loading `<rel>` from an empty scratch folder of its own, the folder
// removed before the test ends.
const GONE_LOADS = (rel) => [
  "const fs = require('fs'), os = require('os'), path = require('path');",
  "const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'gone-'));",
  `try { require(path.join(scratch, ${JSON.stringify(rel)})); }`,
  'finally { fs.rmSync(scratch, { recursive: true, force: true }); }',
  '',
].join('\n');

// `@scope/b`'s build: a tag naming the build, and `@scope/a` as it loads.
const BUILT = (tag) => `module.exports = { built: '${tag}', a: require('@scope/a') };\n`;

// Prints which build of `@scope/b` loaded and the `@scope/a` it carries, then asserts that value.
const BUILT_TEST_OF = (value) => [
  "const b = require('@scope/b');",
  "console.log('b', b.built, b.a);",
  `if (b.a !== ${value}) throw new Error('a via b is ' + b.a);`,
  '',
].join('\n');

/**
 * A scratch workspaces repo with build output: `packages/a` (exports 1) and
 * `packages/b`, whose main is its gitignored `dist/index.js`, built `old`,
 * which requires `@scope/a`; both linked under `node_modules/@scope`.
 */
const mkBuilt = () => {
  const w = mkRepo('red-proof-built-', {
    'package.json': ROOT_WS,
    '.gitignore': 'node_modules/\npackages/*/dist/\n',
    'packages/a/package.json': `${JSON.stringify({ name: '@scope/a', main: 'index.js' })}\n`,
    'packages/a/index.js': 'module.exports = 1;\n',
    'packages/b/package.json': `${JSON.stringify({ name: '@scope/b', main: 'dist/index.js' })}\n`,
    'packages/b/src/index.js': BUILT('src'),
    'tests/ab.test.js': BUILT_TEST_OF(1),
  }, undefined, FOR_NODE);
  linkPackages(w, 'a', 'b');
  w.write('packages/b/dist/index.js', BUILT('old'));
  return w;
};

/**
 * Run the script in the background and send it TERM once `marker` exists,
 * which the command writes; resolves with its exit once it has gone, each
 * wait through the case's context `t`.
 */
const termMidRun = async (t, w, args, marker) => {
  const child = spawn(process.execPath, [SCRIPT, ...args], { cwd: w.repo, env: w.env });
  t.after(() => child.kill('SIGKILL'));
  let said = '';
  let exit = null;
  child.stdout.on('data', (d) => { said += d; });
  child.stderr.on('data', (d) => { said += d; });
  child.on('exit', (code, signal) => { exit = { code, signal }; });
  await t.waitFor(() => assert.ok(exit !== null || fs.existsSync(marker), `the command wrote no marker: ${said}`), { timeout: SPAWN_TIMEOUT });
  assert.ok(fs.existsSync(marker), `the command started and wrote its marker before the script exited: ${said}`);
  child.kill('SIGTERM');
  await t.waitFor(() => assert.notStrictEqual(exit, null, `the script did not exit after TERM: ${said}`), { timeout: SPAWN_TIMEOUT });
  return { ...exit, said };
};

// A command that prints a megabyte to stdout, then fails: a red on an open stdout.
const LOUD_FAIL = "process.stdout.write('x'.repeat(1 << 20)); process.exitCode = 1;";
const STDOUT_CLOSED = 'red-proof: stopped: its stdout was closed';

/**
 * Run the script with its stdout's reading end closed at the start, as a reader
 * that quits early leaves it; resolves with its exit and its stderr once every
 * stream has closed, the wait through the case's context `t`.
 */
const closedReader = async (t, w, args) => {
  const child = spawn(process.execPath, [SCRIPT, ...args], { cwd: w.repo, env: w.env });
  t.after(() => child.kill('SIGKILL'));
  child.stdout.destroy();
  let err = '';
  let closed = null;
  child.stderr.on('data', (d) => { err += d; });
  child.on('close', (code, signal) => { closed = { code, signal }; });
  await t.waitFor(() => assert.ok(closed, `the script did not end with its stdout closed: ${err}`), { timeout: SPAWN_TIMEOUT });
  return { ...closed, err };
};

// A command that prints its folder, the run folders under proof/ and the
// TMPDIR entries as the run sees them, then passes.
const WHERE = (w) => [
  "const fs = require('fs');",
  "console.log('cwd', fs.realpathSync(process.cwd()));",
  `console.log('runs', JSON.stringify(fs.readdirSync(${jsPath(proofBase(homeOf(w)))})));`,
  `console.log('tmp', JSON.stringify(fs.readdirSync(${jsPath(w.tmp)})));`,
].join(' ');

describe('proof red: the verdict', () => {
  test('an edited source the new test needs: red, exit 0, the shared tree untouched', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', TEST_OF(2));
    const before = w.git('status', '--short');
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js']);
    assert.strictEqual(code, 0, `exit 0: ${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assert.ok(err.includes('x is 1'), `the command's own stderr passed through: ${err}`);
    assertNoWorktree(w);
    assert.strictEqual(w.git('status', '--short'), before, 'git status --short is unchanged');
    assert.strictEqual(fs.readFileSync(path.join(w.repo, 'src', 'x.js'), 'utf8'), 'module.exports = 2;\n', 'the edit is still there');
    cleanup(w.dir);
  });

  test('a test tied to nothing the source changed: green, exit 1, naming the path', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', "require('../src/x');\nconsole.log('always fine');\n");
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js']);
    assert.strictEqual(code, 1, `exit 1: ${err}`);
    assert.ok(out.includes('always fine'), `the command's stdout passed through: ${out}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: green: the tests pass without src/x.js', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });
});

describe('proof red: no snapshot', () => {
  test('a repo with no snapshot: exit 2 with the one line, never a verdict', () => {
    const w = mkWorld();
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', TEST_OF(2));
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js']);
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.ok(!out.includes('red-proof: red') && !out.includes('red-proof: green'), `no verdict: ${out}`);
    assert.strictEqual(lines(err).pop(), NO_SNAPSHOT, `the last stderr line: ${err}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a snapshot whose head is a folder, not a file: exit 2 with one red-proof: line last, never a verdict', () => {
    const w = mkWorld();
    const snap = takeSnapshot(w);
    fs.rmSync(path.join(snap, 'head'));
    fs.mkdirSync(path.join(snap, 'head'));
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', TEST_OF(2));
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js']);
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.ok(!out.includes('red-proof: red') && !out.includes('red-proof: green'), `no verdict: ${out}`);
    assert.ok((lines(err).pop() || '').startsWith('red-proof: '), `a red-proof: line last: ${err}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });
});

describe('proof red: the snapshot', () => {
  test('a gitignored .env in a repo with one root package.json is in the copy', () => {
    const w = mkRepo('red-proof-env-', {
      'package.json': `${JSON.stringify({ name: 'single', private: true })}\n`,
      '.gitignore': '.env\n',
      'src/x.js': 'module.exports = 1;\n',
    }, undefined, FOR_NODE);
    w.write('.env', 'KEY="root-env"\n');
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    const check = "const s = require('fs').readFileSync('.env', 'utf8'); console.log('env', s.trim());"
      + " process.exit(s === 'KEY=\"root-env\"\\n' ? 0 : 1);";
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', '-e', check]);
    assert.ok(out.includes('env KEY="root-env"'), `the root .env read in the copy: ${out}${err}`);
    assert.strictEqual(code, 1, `exit 1, the check passed: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: green: the tests pass without src/x.js', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a named path is as the snapshot holds it, not as HEAD or the live tree has it', () => {
    const w = mkWorld();
    w.write('src/x.js', 'module.exports = 3;\n');
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', TEST_OF(2));
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js']);
    assert.ok(err.includes('x is 3'), `the snapshot's version ran: ${err}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a named file created after the snapshot is absent: a test requiring it is red, exit 0', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/new.js', 'module.exports = 3;\n');
    w.write('tests/x.test.js', "if (require('../src/new') !== 3) throw new Error('new');\n");
    const { code, out, err } = runScript(w, ['src/new.js', '--', 'node', 'tests/x.test.js']);
    assert.strictEqual(code, 0, `exit 0: ${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `red: ${out}`);
    assert.ok(err.includes('src/new'), `node could not find it: ${err}`);
    assert.strictEqual(fs.existsSync(path.join(w.repo, 'src', 'new.js')), true, 'the shared tree keeps it');
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a tracked file the snapshot tree lacks is HEAD\'s in the copy: a test requiring it is green, exit 1', () => {
    const w = mkWorld();
    const snap = takeSnapshot(w);
    fs.rmSync(path.join(snap, 'tree', 'src', 'helper.js'));
    w.write('src/x.js', 'module.exports = 2;\n');
    const check = "console.log('helper', require('./src/helper'));";
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', '-e', check]);
    assert.strictEqual(field(out, 'helper'), '0', `HEAD's src/helper.js loaded in the copy: ${out}${err}`);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: green: the tests pass without src/x.js', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('tracked files deleted in the working tree at the claim: the copy lacks the one deleted still and the named one, written again since', () => {
    const w = mkWorld();
    for (const name of ['helper.js', 'w.js']) fs.rmSync(path.join(w.repo, 'src', name));
    takeSnapshot(w);
    w.write('src/w.js', 'module.exports = 200;\n');
    const check = "for (const name of ['helper', 'w', 'y']) console.log(name, require('fs').existsSync('src/' + name + '.js'));";
    const { code, out, err } = runScript(w, ['src/w.js', '--', 'node', '-e', check]);
    assert.strictEqual(field(out, 'helper'), 'false', `the file deleted then and now is absent: ${out}${err}`);
    assert.strictEqual(field(out, 'w'), 'false', `the named file is absent, as at the claim: ${out}${err}`);
    assert.strictEqual(field(out, 'y'), 'true', `the file beside them is there: ${out}${err}`);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    cleanup(w.dir);
  });

  test('since the snapshot: a changed file is live, a deleted one absent, one dirty then and reverted since is HEAD\'s', () => {
    const w = mkWorld();
    w.write('src/w.js', 'module.exports = 999;\n');
    takeSnapshot(w);
    w.write('src/y.js', 'module.exports = 20;\n');
    fs.rmSync(path.join(w.repo, 'src', 'helper.js'));
    w.write('src/w.js', 'module.exports = 100;\n');
    const check = "console.log('y', require('./src/y'));"
      + " console.log('helper', require('fs').existsSync('src/helper.js'));"
      + " console.log('w', require('./src/w'));";
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', '-e', check]);
    assert.strictEqual(field(out, 'y'), '20', `the changed file is live: ${out}${err}`);
    assert.strictEqual(field(out, 'helper'), 'false', `the deleted file is absent: ${out}${err}`);
    assert.strictEqual(field(out, 'w'), '100', `the reverted file is HEAD's: ${out}${err}`);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a commit between the snapshot and the proof: the files it changed are live', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/y.js', 'module.exports = 30;\n');
    w.write('src/added.js', 'module.exports = 4;\n');
    w.git('rm', '-q', 'src/helper.js');
    w.git('add', '-A');
    w.git('commit', '-q', '-m', 'between');
    const check = "console.log('y', require('./src/y'));"
      + " console.log('added', require('./src/added'));"
      + " console.log('helper', require('fs').existsSync('src/helper.js'));";
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', '-e', check]);
    assert.strictEqual(field(out, 'y'), '30', `the committed change is live: ${out}${err}`);
    assert.strictEqual(field(out, 'added'), '4', `the committed new file is there: ${out}${err}`);
    assert.strictEqual(field(out, 'helper'), 'false', `the committed removal is absent: ${out}${err}`);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('the copy is a git repo; after the run the real tree and the snapshot are untouched and the worktree is gone', () => {
    const w = mkWorld();
    w.write('node_modules/tiny/index.js', 'module.exports = 5;\n');
    const snap = takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    const tree = treeOf(w.repo);
    const status = w.git('status', '--short', '--ignored');
    const held = treeOf(snap);
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'git', 'rev-parse', '--show-toplevel']);
    assert.strictEqual(code, 1, `exit 1, git answered in the copy: ${out}${err}`);
    const top = lines(out)[0] || '';
    assert.ok(top !== '' && top !== gitPath(w.repo) && !top.startsWith(`${gitPath(w.repo)}/`), `the copy's own toplevel, not the live repo: ${out}`);
    assert.deepStrictEqual(treeOf(w.repo), tree, 'no file in the real tree added, removed or altered');
    assert.strictEqual(w.git('status', '--short', '--ignored'), status, 'git status --short --ignored is unchanged');
    assert.deepStrictEqual(treeOf(snap), held, 'the snapshot is unchanged');
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a snapshot with no node_modules: the copy reaches the root\'s and a nested package\'s live one', () => {
    const w = mkWorld();
    w.write('package.json', `${JSON.stringify({ name: 'root', private: true })}\n`);
    w.write('pkg/package.json', `${JSON.stringify({ name: 'pkg' })}\n`);
    w.write('pkg/use.js', "module.exports = require('dep');\n");
    w.git('add', '-A');
    w.git('commit', '-q', '-m', 'pkg');
    w.write('node_modules/tiny/index.js', 'module.exports = 5;\n');
    w.write('pkg/node_modules/dep/index.js', 'module.exports = 7;\n');
    const snap = takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', `console.log('tiny', require('tiny'));\nconsole.log('dep', require('../pkg/use'));\n${TEST_OF(2)}`);
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js']);
    assert.strictEqual(field(out, 'tiny'), '5', `the root node_modules reached: ${out}${err}`);
    assert.strictEqual(field(out, 'dep'), '7', `the nested node_modules reached: ${out}${err}`);
    assert.ok(err.includes('x is 1'), `the assertion ran: ${err}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assert.deepStrictEqual(Object.keys(treeOf(snap)).filter((k) => k.split(path.sep).includes('node_modules')), [], 'the snapshot still holds no node_modules');
    assert.strictEqual(fs.readFileSync(path.join(w.repo, 'node_modules', 'tiny', 'index.js'), 'utf8'), 'module.exports = 5;\n', 'the real node_modules is intact');
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a node_modules in an ignored folder: the copy holds its file as a regular file with the live content, the live folder untouched', () => {
    const w = mkWorld();
    w.write('.gitignore', 'node_modules/\ncache/\n');
    w.git('commit', '-q', '-am', 'ignore cache');
    w.write('cache/app/package.json', `${JSON.stringify({ name: 'app' })}\n`);
    w.write('cache/app/node_modules/x/index.js', 'module.exports = 9;\n');
    takeSnapshot(w);
    const live = treeOf(path.join(w.repo, 'cache'));
    const check = "const fs = require('fs'), path = require('path');"
      + " const rel = path.join('cache', 'app', 'node_modules', 'x', 'index.js');"
      + " console.log('inside', fs.realpathSync(rel) === path.join(fs.realpathSync('.'), rel));"
      + " console.log('body', JSON.stringify(fs.readFileSync(rel, 'utf8')));";
    const { code, out, err } = runScript(w, ['src/y.js', '--', 'node', '-e', check]);
    assert.strictEqual(field(out, 'inside'), 'true', `the file is the copy's own, through no link: ${out}${err}`);
    assert.strictEqual(field(out, 'body'), JSON.stringify('module.exports = 9;\n'), `the live content: ${out}${err}`);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.deepStrictEqual(treeOf(path.join(w.repo, 'cache')), live, 'the live cache/ is untouched');
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a workspace link reaches the copy\'s package, a plain and a scoped entry the live repo; rebuilt output is red', () => {
    const w = mkBuilt();
    w.write('node_modules/tiny/index.js', 'module.exports = 5;\n');
    w.write('node_modules/@scope/ext/index.js', 'module.exports = 6;\n');
    takeSnapshot(w);
    w.write('packages/a/index.js', 'module.exports = 2;\n');
    w.write('packages/b/dist/index.js', BUILT('new'));
    w.write('tests/ab.test.js', [
      "const fs = require('fs'), path = require('path');",
      "console.log('root', fs.realpathSync(path.join(__dirname, '..')));",
      "for (const name of ['@scope/a', 'tiny', '@scope/ext']) console.log(name, require.resolve(name), require(name));",
      BUILT_TEST_OF(2),
    ].join('\n'));
    const { code, out, err } = runScript(w, ['packages/a/index.js', '--', 'node', 'tests/ab.test.js']);
    const live = fs.realpathSync(w.repo);
    const root = field(out, 'root');
    assert.ok(root !== '' && root !== live, `the test ran in a copy, not the live root: ${out}${err}`);
    const [a, tiny, ext] = ['@scope/a', 'tiny', '@scope/ext'].map((name) => field(out, name).split(' '));
    assert.ok(a[0].startsWith(`${root}${path.sep}`), `the workspace link resolved inside the copy ${root}: ${a[0]}`);
    assert.strictEqual(a[1], '1', `the copy's package loaded, not the live one: ${out}`);
    assert.strictEqual(tiny[1], '5', `the plain entry reached: ${out}${err}`);
    assert.ok(tiny[0].startsWith(`${live}${path.sep}`), `the plain entry is the live repo's: ${tiny[0]}`);
    assert.strictEqual(ext[1], '6', `the scoped entry reached: ${out}${err}`);
    assert.ok(ext[0].startsWith(`${live}${path.sep}`), `the scoped entry is the live repo's: ${ext[0]}`);
    assert.ok(out.includes('b old 1'), `the snapshot's build of @scope/b loaded the copy's @scope/a: ${out}${err}`);
    assert.ok(err.includes('a via b is 1'), `the assertion ran: ${err}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assert.strictEqual(fs.readFileSync(path.join(w.repo, 'packages', 'b', 'dist', 'index.js'), 'utf8'), BUILT('new'), 'the live build is intact');
    assert.ok(fs.lstatSync(path.join(w.repo, 'node_modules', '@scope', 'a')).isSymbolicLink(), 'the live workspace link is intact');
    assertNoWorktree(w);
    cleanup(w.dir);
  });
});

describe('proof red: the copy', () => {
  test('a named directory: every file under it is the snapshot\'s in the copy', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('src/y.js', 'module.exports = 20;\n');
    const check = "const x = require('./src/x'), y = require('./src/y'); console.log('pair', x, y);"
      + ' process.exit(x === 1 && y === 10 ? 0 : 1);';
    const { code, out, err } = runScript(w, ['src/', '--', 'node', '-e', check]);
    assert.strictEqual(code, 1, `exit 1, the check passed on the snapshot's values: ${out}${err}`);
    assert.ok(out.includes('pair 1 10'), `both the snapshot's: ${out}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: green: the tests pass without src/', `the last stdout line: ${out}`);
    cleanup(w.dir);
  });

  test('a file HEAD holds under a named folder the snapshot lacks is absent in the copy, the snapshot\'s own files there: red, exit 0', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/extra.js', 'module.exports = 5;\n');
    w.git('add', '-A');
    w.git('commit', '-q', '-m', 'extra');
    w.write('src/x.js', 'module.exports = 2;\n');
    const check = "const fs = require('fs'); console.log('extra', fs.existsSync('src/extra.js'));"
      + " console.log('pair', require('./src/x'), require('./src/y')); require('./src/extra');";
    const { code, out, err } = runScript(w, ['src', '--', 'node', '-e', check]);
    assert.strictEqual(field(out, 'extra'), 'false', `HEAD's src/extra.js is absent in the copy: ${out}${err}`);
    assert.strictEqual(field(out, 'pair'), '1 10', `the snapshot's own files under src are there: ${out}${err}`);
    assert.ok(err.includes('src/extra'), `the require saw it missing: ${err}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  // A path HEAD holds as one kind (file or folder) and the snapshot as the other.
  for (const [label, head, held, check, want] of [
    ['a file in HEAD, a folder at the claim', { conf: 'file\n' }, (w) => w.write('conf/inner.txt', 'inner\n'),
      "const fs = require('fs'); console.log('kind', fs.statSync('conf').isDirectory(), fs.readFileSync('conf/inner.txt', 'utf8').trim());",
      'true inner'],
    ['a folder in HEAD, a file at the claim', { 'cfg/a.txt': 'a\n' }, (w) => w.write('cfg', 'flat\n'),
      "const fs = require('fs'); console.log('kind', fs.statSync('cfg').isFile(), fs.readFileSync('cfg', 'utf8').trim());",
      'true flat'],
  ]) {
    test(`${label}: the copy holds the claim's kind, the command runs, green, exit 1`, () => {
      const w = mkWorld();
      for (const [rel, body] of Object.entries(head)) w.write(rel, body);
      w.git('add', '-A');
      w.git('commit', '-q', '-m', 'kind');
      fs.rmSync(path.join(w.repo, Object.keys(head)[0].split('/')[0]), { recursive: true });
      held(w);
      takeSnapshot(w);
      w.write('src/x.js', 'module.exports = 2;\n');
      const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', '-e', check]);
      assert.strictEqual(field(out, 'kind'), want, `the command saw the claim's kind: ${out}${err}`);
      assert.strictEqual(code, 1, `exit 1, never a stop from the fill: ${out}${err}`);
      assert.strictEqual(lines(out).pop(), 'red-proof: green: the tests pass without src/x.js', `the last stdout line: ${out}`);
      assertNoWorktree(w);
      cleanup(w.dir);
    });
  }

  test('a file at the claim committed as a folder since: the copy holds the folder, a verdict, never a stop from the fill', () => {
    const w = mkWorld();
    w.write('src/a', 'file\n');
    w.git('add', '-A');
    w.git('commit', '-q', '-m', 'a file');
    takeSnapshot(w);
    w.git('rm', '-q', 'src/a');
    w.write('src/a/inner.js', 'module.exports = 3;\n');
    w.git('add', '-A');
    w.git('commit', '-q', '-m', 'a folder');
    w.write('src/x.js', 'module.exports = 2;\n');
    const check = "const fs = require('fs'); console.log('kind', fs.statSync('src/a').isDirectory(), require('./src/a/inner'));";
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', '-e', check]);
    assert.strictEqual(field(out, 'kind'), 'true 3', `the copy holds the committed folder: ${out}${err}`);
    assert.ok(code === 0 || code === 1, `a verdict, exit 0 or 1: ${code} ${out}${err}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('an edited path with a space in its name, not named, reaches the copy', () => {
    const w = mkWorld();
    w.write('src/a b.txt', 'old\n');
    w.git('add', '-A');
    w.git('commit', '-q', '-m', 'spaced');
    takeSnapshot(w);
    w.write('src/a b.txt', 'new\n');
    const check = "process.exit(require('fs').readFileSync('src/a b.txt', 'utf8') === 'new\\n' ? 0 : 1)";
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', '-e', check]);
    assert.strictEqual(code, 1, `exit 1, the copy holds the edit: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: green: the tests pass without src/x.js', `the last stdout line: ${out}`);
    cleanup(w.dir);
  });

  test('a renamed file, not named: the copy has the new name and lacks the old', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.git('mv', 'src/helper.js', 'src/moved.js');
    const check = "const fs = require('fs'); process.exit(fs.existsSync('src/moved.js') && !fs.existsSync('src/helper.js') ? 0 : 1)";
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', '-e', check]);
    assert.strictEqual(code, 1, `exit 1, the copy holds the rename whole: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: green: the tests pass without src/x.js', `the last stdout line: ${out}`);
    cleanup(w.dir);
  });

  test('a live symlink in the working diff arrives as a symlink', () => {
    const w = mkWorld();
    takeSnapshot(w);
    fs.symlinkSync('x.js', path.join(w.repo, 'src', 'link.js'));
    const check = "process.exit(require('fs').lstatSync('src/link.js').isSymbolicLink() ? 0 : 1)";
    const { code, out, err } = runScript(w, ['src/y.js', '--', 'node', '-e', check]);
    assert.strictEqual(code, 1, `exit 1, the copy holds the link: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: green: the tests pass without src/y.js', `the last stdout line: ${out}`);
    cleanup(w.dir);
  });

  test('a dangling symlink in the working diff arrives as one, never a stop', () => {
    const w = mkWorld();
    takeSnapshot(w);
    fs.symlinkSync('nowhere.js', path.join(w.repo, 'src', 'dead.js'));
    const check = "process.exit(require('fs').lstatSync('src/dead.js').isSymbolicLink() ? 0 : 1)";
    const { code, out, err } = runScript(w, ['src/y.js', '--', 'node', '-e', check]);
    assert.strictEqual(code, 1, `exit 1, the copy holds the dangling link: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: green: the tests pass without src/y.js', `the green verdict, never node's own exit 1: ${out}${err}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });
});

describe('proof red: workspaces', () => {
  test('a package\'s own node_modules is reachable from the copy: dep resolves, green, exit 1', () => {
    const w = mkWorkspaces();
    takeSnapshot(w);
    w.write('packages/a/index.js', 'module.exports = 2;\n');
    const { code, out, err } = runScript(w, ['packages/a/index.js', '--', 'node', 'packages/a/dep.test.js']);
    assert.ok(out.includes('dep 7 '), `dep resolved through packages/a/node_modules: ${out}${err}`);
    assert.ok(field(out, 'dep').endsWith(path.join('packages', 'a', 'node_modules', 'dep', 'index.js')), `the nested package's file: ${out}`);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: green: the tests pass without packages/a/index.js', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a workspace package\'s bin runs the copy\'s code: red on its named source, exit 0', () => {
    const w = mkRepo('red-proof-bin-', {
      'package.json': ROOT_WS,
      '.gitignore': 'node_modules/\n',
      'packages/cli/package.json': `${JSON.stringify({ name: '@scope/cli', bin: { cli: 'bin.js' } })}\n`,
      'packages/cli/bin.js': [
        '#!/usr/bin/env node',
        "const v = require('./lib');",
        "console.log('lib', v);",
        "if (v !== 2) { console.error('lib is ' + v); process.exit(1); }",
        '',
      ].join('\n'),
      'packages/cli/lib.js': 'module.exports = 1;\n',
    }, undefined, FOR_NODE);
    linkPackages(w, 'cli');
    fs.mkdirSync(path.join(w.repo, 'node_modules', '.bin'));
    fs.symlinkSync(path.join('..', '@scope', 'cli', 'bin.js'), path.join(w.repo, 'node_modules', '.bin', 'cli'));
    takeSnapshot(w);
    w.write('packages/cli/lib.js', 'module.exports = 2;\n');
    const { code, out, err } = runScript(w, ['packages/cli/lib.js', '--', 'node', 'node_modules/.bin/cli']);
    assert.strictEqual(field(out, 'lib'), '1', `the bin loaded the snapshot's lib: ${out}${err}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assert.strictEqual(fs.readFileSync(path.join(w.repo, 'packages', 'cli', 'lib.js'), 'utf8'), 'module.exports = 2;\n', 'the live lib is intact');
    assertNoWorktree(w);
    cleanup(w.dir);
  });
});

describe('proof red: a command that cannot run', () => {
  test('a command not on PATH: exit 2, never red', () => {
    const w = mkWorld();
    takeSnapshot(w);
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'definitely-not-a-command']);
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.ok(!out.includes('red-proof: red') && !out.includes('red-proof: green'), `no verdict: ${out}`);
    assert.strictEqual(lines(err).pop(), 'red-proof: command not runnable: definitely-not-a-command', `the last stderr line: ${err}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a node test file the copy lacks: exit 2, naming it, never red', () => {
    const w = mkWorld();
    takeSnapshot(w);
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', '--test', 'nope.test.js']);
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.ok(!out.includes('red-proof: red'), `no verdict: ${out}`);
    assert.strictEqual(lines(err).pop(), 'red-proof: test file not in the copy: nope.test.js', `the last stderr line: ${err}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });
});

describe('proof red: naming a path', () => {
  test('an absolute path to the source: red, exit 0', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', TEST_OF(2));
    // Git Bash hands a native program a typed path in git's spelling.
    const abs = gitPath(path.join(w.repo, 'src', 'x.js'));
    const { code, out, err } = runScript(w, [abs, '--', 'node', 'tests/x.test.js']);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a ../ path from a nested directory: red, exit 0', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', TEST_OF(2));
    const { code, out, err } = runScript(w, ['../src/x.js', '--', 'node', 'x.test.js'], path.join(w.repo, 'tests'));
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a path in neither the tree nor the working diff: exit 2, naming it', () => {
    const w = mkWorld();
    takeSnapshot(w);
    const { code, out, err } = runScript(w, ['src/typo.js', '--', 'node', 'tests/x.test.js']);
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.strictEqual(out, '', 'nothing on stdout, the command never ran');
    assert.strictEqual(err, "red-proof: src/typo.js is not in this repo's tree or working diff\n", `the one line: ${err}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a path outside the repo: exit 2, naming it', () => {
    const w = mkWorld();
    takeSnapshot(w);
    const outside = gitPath(w.tmp);
    const { code, out, err } = runScript(w, [outside, '--', 'node', 'tests/x.test.js']);
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.strictEqual(err, `red-proof: ${outside} is not in this repo's tree or working diff\n`, `the one line: ${err}`);
    cleanup(w.dir);
  });
});

describe('proof red: usage', () => {
  test('no --, no path, no command: exit 2 with one red-proof: line', () => {
    const w = mkWorld();
    takeSnapshot(w);
    for (const args of [['src/x.js', 'node', 'tests/x.test.js'], ['--', 'node', 'tests/x.test.js'], ['src/x.js', '--']]) {
      const { code, out, err } = runScript(w, args);
      assert.strictEqual(code, 2, `exit 2 for ${args.join(' ')}: ${err}`);
      assert.strictEqual(out, '', `nothing on stdout for ${args.join(' ')}`);
      assert.strictEqual(lines(err).length, 1, `one stderr line for ${args.join(' ')}: ${err}`);
      assert.ok(err.startsWith('red-proof: '), `a red-proof: line: ${err}`);
    }
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('outside a git repo: exit 2 with a red-proof: line', () => {
    const w = mkWorld();
    const { code, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js'], w.tmp);
    assert.strictEqual(code, 2, `exit 2: ${err}`);
    assert.ok(lines(err).length === 1 && err.startsWith('red-proof: '), `one red-proof: line: ${err}`);
    cleanup(w.dir);
  });

  test('a directory the copy cannot enter: exit 2 with a red-proof: line, never a verdict', () => {
    const w = mkWorld();
    takeSnapshot(w);
    const only = path.join(w.repo, 'new');
    fs.mkdirSync(only);
    const { code, out, err } = runScript(w, ['../src/x.js', '--', 'false'], only);
    assert.strictEqual(code, 2, `exit 2, an internal failure: ${out}${err}`);
    assert.ok(!out.includes('red-proof: green') && !out.includes('red-proof: red'), `no verdict: ${out}`);
    assert.ok(lines(err).pop().startsWith('red-proof: '), `a red-proof: line last: ${err}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });
});

describe('proof red: a module that fails to load', () => {
  test('a test failing on Cannot find module: exit 2 naming the module, never red', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('tests/x.test.js', `require('nope-missing');\n${TEST_OF(1)}`);
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js']);
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.ok(!out.includes('red-proof: red') && !out.includes('red-proof: green'), `no verdict: ${out}`);
    assert.ok(err.includes("Cannot find module 'nope-missing'"), `the command's output still printed: ${err}`);
    assert.strictEqual(lines(err).pop(), 'red-proof: not runnable: a module failed to load: nope-missing', `the last stderr line: ${err}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('load-error text naming paths outside the copy, beside a real assertion failure: red, exit 0', () => {
    const w = mkWorld();
    takeSnapshot(w);
    const elsewhere = path.join(w.dir, 'elsewhere');
    const quoted = [
      `Error: Cannot find module '${path.join(elsewhere, 'x.js')}'`,
      'Require stack:',
      `- ${path.join(elsewhere, 'y.js')}`,
      "  code: 'MODULE_NOT_FOUND',",
    ].join('\n');
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', `console.error(${JSON.stringify(quoted)});\n${TEST_OF(2)}`);
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js']);
    assert.ok(err.includes('MODULE_NOT_FOUND') && err.includes('x is 1'), `both the quoted text and the assertion printed: ${err}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('an ESM import failing with ERR_MODULE_NOT_FOUND: exit 2, never red', () => {
    const w = mkWorld();
    w.write('tests/esm.test.mjs', "import '../src/gone.mjs';\n");
    w.git('add', '-A');
    w.git('commit', '-q', '-m', 'esm');
    takeSnapshot(w);
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/esm.test.mjs']);
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.ok(!out.includes('red-proof: red') && !out.includes('red-proof: green'), `no verdict: ${out}`);
    assert.ok(err.includes('ERR_MODULE_NOT_FOUND'), `the command's output still printed: ${err}`);
    const last = lines(err).pop();
    assert.ok(last.startsWith('red-proof: not runnable: a module failed to load: ') && last.endsWith('gone.mjs'), `the last stderr line names the module: ${err}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a named new file a test loads through a workspace package\'s exports map: red, exit 0', () => {
    const w = mkExports();
    takeSnapshot(w);
    w.write('packages/a/src/new.js', 'module.exports = 3;\n');
    w.write('tests/new.test.js', LOADS('@scope/a/new'));
    const { code, out, err } = runScript(w, ['packages/a/src/new.js', '--', 'node', 'tests/new.test.js']);
    assert.ok(err.includes(path.join('node_modules', '@scope', 'a', 'src', 'new.js')), `node named it through the workspace link: ${err}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a named new file a test loads as a bare specifier from a package with no exports map: red, exit 0', () => {
    const w = mkWorkspaces();
    takeSnapshot(w);
    w.write('packages/a/new.js', 'module.exports = 3;\n');
    w.write('tests/new.test.js', LOADS('@scope/a/new'));
    const { code, out, err } = runScript(w, ['packages/a/new.js', '--', 'node', 'tests/new.test.js']);
    assert.ok(err.includes("Cannot find module '@scope/a/new'"), `node named the bare specifier: ${err}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a named new file a test loads through a link in a scratch folder it removes before it ends: red, exit 0', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/new.js', 'module.exports = 3;\n');
    w.write('tests/new.test.js', LINKED_LOADS('new.js'));
    const { code, out, err } = runScript(w, ['src/new.js', '--', 'node', 'tests/new.test.js']);
    assert.ok(err.includes(path.join('src', 'new.js')), `node named it through the scratch link: ${err}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a named new file a test loads with no extension through a link in a scratch folder it removes before it ends: red, exit 0', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/new.js', 'module.exports = 3;\n');
    w.write('tests/new.test.js', LINKED_LOADS('new'));
    const { code, out, err } = runScript(w, ['src/new.js', '--', 'node', 'tests/new.test.js']);
    assert.ok(err.includes(path.join('src', 'new')), `node named it through the scratch link: ${err}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a missing file under a scratch folder removed before the end, its name a named path the copy holds: exit 2 naming the module, never red', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/held.test.js', GONE_LOADS('lib/x.js'));
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/held.test.js']);
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.ok(!out.includes('red-proof: red') && !out.includes('red-proof: green'), `no verdict: ${out}`);
    const last = lines(err).pop() || '';
    assert.ok(last.startsWith('red-proof: not runnable: a module failed to load: ') && last.endsWith(path.join('lib', 'x.js')), `the last stderr line names the module: ${err}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a missing file no named path covers, loaded through a scratch link removed before the end: exit 2 naming the module, never red', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/gone.test.js', LINKED_LOADS('gone.js'));
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/gone.test.js']);
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.ok(!out.includes('red-proof: red') && !out.includes('red-proof: green'), `no verdict: ${out}`);
    const last = lines(err).pop() || '';
    assert.ok(last.startsWith('red-proof: not runnable: a module failed to load: ') && last.endsWith(path.join('src', 'gone.js')), `the last stderr line names the module: ${err}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  // The second temp folder holds the home, so the run folder sits under it.
  for (const [label, tmpOf] of [['', (w) => w.tmp], [', the run folder under the temp folder', (w) => w.dir]]) {
    test(`a file beside the repo the copy cannot reach, its name a named path's${label}: exit 2 naming the module, never red`, () => {
      const w = mkWorld();
      takeSnapshot(w);
      fs.mkdirSync(path.join(w.dir, 'lib'));
      fs.writeFileSync(path.join(w.dir, 'lib', 'new.js'), 'module.exports = 3;\n');
      w.write('src/new.js', 'module.exports = 3;\n');
      w.write('tests/beside.test.js', "if (require(require('path').join(__dirname, '..', '..', 'lib', 'new.js')) !== 3) throw new Error('not 3');\n");
      const { code, out, err } = runScript(w, ['src/new.js', '--', 'node', 'tests/beside.test.js'], w.repo, nodeTempEnv(tmpOf(w), w.env));
      assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
      assert.ok(!out.includes('red-proof: red') && !out.includes('red-proof: green'), `no verdict: ${out}`);
      const last = lines(err).pop() || '';
      assert.ok(last.startsWith('red-proof: not runnable: a module failed to load: ') && last.endsWith(path.join('lib', 'new.js')), `the last stderr line names the module: ${err}`);
      assertNoWorktree(w);
      cleanup(w.dir);
    });
  }

  // The same two loads of a file no named path covers, and the module each names.
  for (const [label, world, module] of [
    ['through the exports map', mkExports, path.join('node_modules', '@scope', 'a', 'src', 'gone.js')],
    ['as a bare specifier', mkWorkspaces, ': @scope/a/gone'],
  ]) {
    test(`a missing file loaded ${label}, not a named path: exit 2 naming the module, never red`, () => {
      const w = world();
      takeSnapshot(w);
      w.write('packages/a/index.js', 'module.exports = 2;\n');
      w.write('tests/gone.test.js', LOADS('@scope/a/gone'));
      const { code, out, err } = runScript(w, ['packages/a/index.js', '--', 'node', 'tests/gone.test.js']);
      assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
      assert.ok(!out.includes('red-proof: red') && !out.includes('red-proof: green'), `no verdict: ${out}`);
      const last = lines(err).pop() || '';
      assert.ok(last.startsWith('red-proof: not runnable: a module failed to load: ') && last.endsWith(module), `the last stderr line names the module: ${err}`);
      assertNoWorktree(w);
      cleanup(w.dir);
    });
  }
});

describe('proof red: the test summary', () => {
  test('a node --test glob matching nothing: exit 2, no test ran, never a verdict', () => {
    const w = mkWorld();
    takeSnapshot(w);
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', '--test', '--test-reporter=spec', 'tests/none/*.test.js']);
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.ok(!out.includes('red-proof: red') && !out.includes('red-proof: green'), `no verdict: ${out}`);
    assert.strictEqual(lines(err).pop(), 'red-proof: not runnable: no test ran', `the last stderr line: ${err}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a wrapper that runs a green node --test, then exits 3: exit 2, no test failed, never red', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('tests/x.test.js', NODE_TEST_OF(1));
    const { code, out, err } = runScript(w, ['src/x.js', '--', ...WRAPPER("go(process.execPath, ['--test', 'tests/x.test.js']);\nprocess.exit(3);")]);
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.ok(!out.includes('red-proof: red') && !out.includes('red-proof: green'), `no verdict: ${out}`);
    assert.strictEqual(lines(err).pop(), 'red-proof: not runnable: no test failed; the command stopped another way', `the last stderr line: ${err}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('an edited source the new node --test case needs, its summary failing one: red, exit 0', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', NODE_TEST_OF(2));
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', '--test', 'tests/x.test.js']);
    assert.match(out, /^# fail 1$|^ℹ fail 1$/m, `the summary counted one failed test: ${out}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a real red whose test first prints # tests 1 and # fail 0 at column zero, no whole block: red, exit 0', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', `${PRINTS(['# tests 1', '# fail 0'])}${TEST_OF(2)}`);
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js']);
    assert.match(out, /^# tests 1$/m, `the fragment printed at column zero: ${out}`);
    assert.match(out, /^# fail 0$/m, `the fragment printed at column zero: ${out}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test("a real red whose test first prints node's whole tap block indented by two spaces: red, exit 0", () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', `${PRINTS(TAP_BLOCK.map((l) => `  ${l}`))}${TEST_OF(2)}`);
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js']);
    assert.match(out, /^  # fail 0$/m, `the indented block printed: ${out}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a node --test case whose promise never settles, its summary failing none and cancelling one: red, exit 0', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('tests/x.test.js', [
      "const test = require('node:test');",
      "require('../src/x');",
      "test('slow', { timeout: 50 }, () => new Promise(() => {}));",
      '',
    ].join('\n'));
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', '--test', 'tests/x.test.js']);
    assert.match(out, /^# fail 0$|^ℹ fail 0$/m, `the summary counted no failed test: ${out}`);
    assert.match(out, /^# cancelled 1$|^ℹ cancelled 1$/m, `the summary counted one cancelled test: ${out}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });
});

// A node --test command writes no summary line, so node's block still decides:
// the three node --test cases above. A command with neither is judged by its
// exit code: the two cases of `proof red: the verdict`.
describe('proof red: the kit runner\'s summary file', () => {
  const NO_TEST_RAN = 'red-proof: not runnable: no test ran';
  const NO_TEST_FAILED = 'red-proof: not runnable: no test failed; the command stopped another way';

  // Where the run's output holds the runner's totals line for `passed` and `failed`, -1 when it does not.
  const totalsAt = (said, passed, failed) => linesOf(said).findIndex((line) => line.startsWith(`${passed} passed, ${failed} failed`));

  // No verdict line on stdout, and `want` the last stderr line.
  const assertStop = (code, out, err, want) => {
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.ok(!out.includes('red-proof: red') && !out.includes('red-proof: green'), `no verdict: ${out}`);
    assert.strictEqual(lines(err).pop(), want, `the last stderr line: ${err}`);
  };

  test('a runner case that fails without the source: red, exit 0', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', NODE_TEST_OF(2));
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', RUNNER]);
    assert.ok(totalsAt(`${out}${err}`, 0, 1) >= 0, `the kit's runner ran the case and failed it: ${out}${err}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a runner stopped before any suite by a WORKKIT_SUITE_TIMEOUT that is no number: exit 2, no test ran, never red', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', NODE_TEST_OF(2));
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', RUNNER], w.repo, { ...w.env, WORKKIT_SUITE_TIMEOUT: 'abc' });
    assert.ok(`${out}${err}`.includes('WORKKIT_SUITE_TIMEOUT must be a positive whole number of milliseconds, got abc'), `the runner stopped at its start: ${out}${err}`);
    assertStop(code, out, err, NO_TEST_RAN);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a runner that cannot load a named file of its own, so no test runs: exit 2 naming the module, never red', () => {
    const w = mkWorld();
    copyPackedCore(path.join(w.repo, 'packages', 'core'));
    w.git('add', '-A');
    w.git('commit', '-q', '-m', 'core');
    takeSnapshot(w);
    w.write('packages/core/test/lib/new.js', 'export default 1;\n');
    // The import goes after the shebang line, which must stay first.
    w.write('packages/core/test/run.js', fs.readFileSync(path.join(CORE, 'test', 'run.js'), 'utf8').replace('\n', "\nimport './lib/new.js';\n"));
    const { code, out, err } = runScript(w, ['packages/core/test/lib/new.js', '--', 'node', 'packages/core/bin/workkit.js', 'test']);
    assert.ok(err.includes('ERR_MODULE_NOT_FOUND'), `the runner failed to load: ${err}`);
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.ok(!out.includes('red-proof: red') && !out.includes('red-proof: green'), `no verdict: ${out}`);
    const last = lines(err).pop() || '';
    assert.ok(last.startsWith('red-proof: not runnable: a module failed to load: ') && last.endsWith(path.join('lib', 'new.js')), `the last stderr line names the module: ${err}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a suite whose workkit-core harness cannot load a named file, the runner writing its summary: red, exit 0', () => {
    const w = mkWorld();
    copyPackedCore(path.join(w.repo, 'packages', 'core'));
    w.write('tests/harness.test.js', "require('../packages/core/test/index.js');\n");
    w.git('add', '-A');
    w.git('commit', '-q', '-m', 'core');
    takeSnapshot(w);
    w.write('packages/core/test/lib/new.js', 'export default 1;\n');
    w.write('packages/core/test/index.js', `import './lib/new.js';\n${fs.readFileSync(path.join(CORE, 'test', 'index.js'), 'utf8')}`);
    const { code, out, err } = runScript(w, ['packages/core/test/lib/new.js', '--', 'node', 'packages/core/bin/workkit.js', 'test', 'tests/harness.test.js']);
    assert.ok(`${out}${err}`.includes(path.join('test', 'index.js')) && totalsAt(`${out}${err}`, 0, 1) >= 0, `the runner failed the suite on the harness's load: ${out}${err}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a runner whose every case passes, then a later step that exits 3: exit 2, no test failed, never red', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('tests/x.test.js', NODE_TEST_OF(1));
    const { code, out, err } = runScript(w, ['src/x.js', '--', ...WRAPPER('process.exit(go(process.execPath, [process.argv[1]]) || 3);'), RUNNER]);
    assert.ok(totalsAt(`${out}${err}`, 1, 0) >= 0, `the runner passed its one case: ${out}${err}`);
    assertStop(code, out, err, NO_TEST_FAILED);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  test('a runner whose every case is skipped: exit 2, no test ran, never green', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('tests/x.test.js', [
      "const test = require('node:test');",
      "require('../src/x');",
      "test('x', { skip: 'not here' }, () => {});",
      '',
    ].join('\n'));
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', RUNNER]);
    assert.ok(`${out}${err}`.includes('not here'), `the runner listed the skip: ${out}${err}`);
    assertStop(code, out, err, NO_TEST_RAN);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  // The failing run comes first, so a read of the last line alone would find no failed test.
  test('a command that starts the runner twice, the first run failing a case and the second passing: red, exit 0', () => {
    const w = mkWorld();
    w.write('tests/a.test.js', "const test = require('node:test');\ntest('a', () => {});\n");
    w.git('add', '-A');
    w.git('commit', '-q', '-m', 'a passing suite');
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', NODE_TEST_OF(2));
    const both = WRAPPER([
      "const codes = ['tests/x.test.js', 'tests/a.test.js'].map((suite) => go(process.execPath, [process.argv[1], suite]));",
      'process.exit(codes.every((c) => c === 0) ? 0 : 1);',
    ].join('\n'));
    const { code, out, err } = runScript(w, ['src/x.js', '--', ...both, RUNNER]);
    const said = `${out}${err}`;
    const [failing, passing] = [totalsAt(said, 0, 1), totalsAt(said, 1, 0)];
    assert.ok(failing >= 0 && passing > failing, `both runs ran, the failing one first: ${said}`);
    assert.strictEqual(code, 0, `exit 0: ${said}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  /**
   * `workkit proof red` on src/x.js around the kit's runner, started with `runnerArgs`, at a
   * root holding cases `shared root` and `other root` and workspace package m on `workkit test` holding
   * `shared m`, which fails without the source, and `other m`. The command copies the summary
   * file before red.js reads it, so the case sees the run's lines.
   */
  const redOverPackage = (runnerArgs) => {
    const packageTestOf = (value) => [
      "const test = require('node:test');",
      "const x = require('../../../src/x');",
      `test('shared m', () => { if (x !== ${value}) throw new Error('x is ' + x); });`,
      "test('other m', () => {});",
      '',
    ].join('\n');
    const w = mkRepo('red-proof-packages-', {
      'package.json': `${JSON.stringify({ name: 'root', private: true, workspaces: ['packages/*'] })}\n`,
      '.gitignore': 'node_modules/\n',
      'src/x.js': 'module.exports = 1;\n',
      'tests/root.test.js': "const test = require('node:test');\ntest('shared root', () => {});\ntest('other root', () => {});\n",
      'packages/m/package.json': `${JSON.stringify({ name: 'm', private: true, scripts: { test: 'workkit test' } })}\n`,
      'packages/m/test/m.test.js': packageTestOf(1),
    }, undefined, FOR_NODE);
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('packages/m/test/m.test.js', packageTestOf(2));
    const copy = path.join(w.dir, 'summary.copy');
    const command = WRAPPER([
      'const [runner, copy, ...rest] = process.argv.slice(1);',
      'const s = go(process.execPath, [runner, ...rest]);',
      "require('fs').copyFileSync(process.env.WORKKIT_TEST_SUMMARY, copy);",
      'process.exit(s);',
    ].join('\n'));
    const env = { ...w.env, PATH: joinPath(coreBin(), w.env.PATH) };
    const res = runScript(w, ['src/x.js', '--', ...command, RUNNER, copy, ...runnerArgs], w.repo, env);
    const summary = fs.existsSync(copy) ? lines(fs.readFileSync(copy, 'utf8')) : null;
    cleanup(w.dir);
    return { ...res, summary };
  };

  test('a root run whose workspace package fails a test without the source: red, exit 0, its one line summing the root\'s counts and the package\'s', { skip: skipWithoutNpm() }, () => {
    const { code, out, err, summary } = redOverPackage([]);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assert.deepStrictEqual(summary, ['{"passed":3,"failed":1}'], `the root's two passes and the package's pass and failure, one line: ${out}${err}`);
  });

  test('a filtered root run whose workspace package\'s matching case fails without the source: red, its one line summing the root\'s matched counts and the package\'s', { skip: skipWithoutNpm() }, () => {
    const { code, out, err, summary } = redOverPackage(['--filter=shared']);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assert.deepStrictEqual(summary, ['{"passed":1,"failed":1}'], `shared root's pass and shared m's failure, one line: ${out}${err}`);
  });

  test('a summary file holding a line that is not the counts JSON: exit 2, the summary cannot be read, never red', () => {
    for (const junk of ['not json', '{"passed":1}']) {
      const w = mkWorld();
      takeSnapshot(w);
      const command = `require('fs').appendFileSync(process.env.WORKKIT_TEST_SUMMARY, ${JSON.stringify(`${junk}\n`)}); process.exit(1);`;
      const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', '-e', command]);
      assertStop(code, out, err, 'red-proof: not runnable: the test summary cannot be read');
      assertNoWorktree(w);
      cleanup(w.dir);
    }
  });
});

describe('proof red --live', () => {
  test('--live on an edited source the new test needs: red, exit 0, run in the live tree, the file back byte for byte', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', LIVE_TEST_OF(2));
    const before = liveState(w, 'src/x.js');
    const { code, out, err } = runScript(w, ['--live', 'src/x.js', '--', 'node', 'tests/x.test.js']);
    assert.strictEqual(field(out, 'cwd'), fs.realpathSync(w.repo), `the command ran where the caller stands: ${out}${err}`);
    assert.ok(err.includes('x is 1'), `the snapshot's version ran in the live tree: ${err}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertRestored(w, 'src/x.js', before);
    cleanup(w.dir);
  });

  test('--live, a test tied to nothing the source changed: green, exit 1, the file back', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', "console.log('x', require('../src/x'));\n");
    const before = liveState(w, 'src/x.js');
    const { code, out, err } = runScript(w, ['--live', 'src/x.js', '--', 'node', 'tests/x.test.js']);
    assert.strictEqual(field(out, 'x'), '1', `the snapshot's version was in the live tree for the run: ${out}${err}`);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: green: the tests pass without src/x.js', `the last stdout line: ${out}`);
    assertRestored(w, 'src/x.js', before);
    cleanup(w.dir);
  });

  test('--live naming a file the snapshot lacks: absent from the live tree for the run, back after', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/new.js', 'module.exports = 3;\n');
    const before = liveState(w, 'src/new.js');
    const check = "console.log('new', require('fs').existsSync('src/new.js'));";
    const { code, out, err } = runScript(w, ['--live', 'src/new.js', '--', 'node', '-e', check]);
    assert.strictEqual(field(out, 'new'), 'false', `the command saw it absent: ${out}${err}`);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assertRestored(w, 'src/new.js', before);
    cleanup(w.dir);
  });

  test('--live, a named new file a test loads through a workspace package\'s exports map: red, exit 0, the file back', () => {
    const w = mkExports();
    takeSnapshot(w);
    w.write('packages/a/src/new.js', 'module.exports = 3;\n');
    w.write('tests/new.test.js', LOADS('@scope/a/new'));
    const before = liveState(w, 'packages/a/src/new.js');
    const { code, out, err } = runScript(w, ['--live', 'packages/a/src/new.js', '--', 'node', 'tests/new.test.js']);
    assert.ok(err.includes(path.join('node_modules', '@scope', 'a', 'src', 'new.js')), `node named it through the workspace link: ${err}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertRestored(w, 'packages/a/src/new.js', before);
    cleanup(w.dir);
  });

  test('--live with a command not on PATH: exit 2, never a verdict, the file back', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    const before = liveState(w, 'src/x.js');
    const { code, out, err } = runScript(w, ['--live', 'src/x.js', '--', 'definitely-not-a-command']);
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.ok(!out.includes('red-proof: red') && !out.includes('red-proof: green'), `no verdict: ${out}`);
    const last = lines(err).pop() || '';
    assert.ok(last.startsWith('red-proof: ') && last.includes('definitely-not-a-command'), `a red-proof: line naming the command last: ${err}`);
    assertRestored(w, 'src/x.js', before);
    cleanup(w.dir);
  });

  test('--live naming a folder holding node_modules: exit 2, never a verdict, the live tree unchanged', () => {
    const w = mkWorkspaces();
    takeSnapshot(w);
    w.write('packages/a/index.js', 'module.exports = 2;\n');
    const tree = treeOf(w.repo);
    const status = w.git('status', '--short');
    const { code, out, err } = runScript(w, ['--live', 'packages/a', '--', 'node', 'tests/a.test.js']);
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.ok(!out.includes('red-proof: red') && !out.includes('red-proof: green'), `no verdict: ${out}`);
    assert.ok((lines(err).pop() || '').startsWith('red-proof: --live cannot name a folder holding node_modules'), `the last stderr line: ${err}`);
    assert.deepStrictEqual(treeOf(w.repo), tree, 'no file in the live tree added, removed or altered');
    assert.strictEqual(w.git('status', '--short'), status, 'git status --short is unchanged');
    cleanup(w.dir);
  });

  test('--live naming a folder whose only node_modules is no package\'s: accepted, the swap made, the folder back', () => {
    const w = mkWorld();
    w.write('tools/run.js', 'module.exports = 1;\n');
    w.git('add', '-A');
    w.git('commit', '-q', '-m', 'tools');
    w.write('tools/node_modules/x/index.js', 'module.exports = 9;\n');
    takeSnapshot(w);
    w.write('tools/run.js', 'module.exports = 2;\n');
    const before = liveState(w, 'tools/run.js');
    const check = "const v = require('./tools/run'); console.log('run', v); if (v !== 2) process.exit(1);";
    const { code, out, err } = runScript(w, ['--live', 'tools', '--', 'node', '-e', check]);
    assert.strictEqual(field(out, 'run'), '1', `the snapshot's tools/ was in the live tree for the run: ${out}${err}`);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assertRestored(w, 'tools/run.js', before);
    assert.strictEqual(fs.readFileSync(path.join(w.repo, 'tools', 'node_modules', 'x', 'index.js'), 'utf8'), 'module.exports = 9;\n', 'the live node_modules under tools/ is intact');
    cleanup(w.dir);
  });

  test('--live and a TERM to the script mid-run: exit 143, the file back', {
    skip: skipWithoutCaughtSignal(),
  }, async (t) => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    const before = liveState(w, 'src/x.js');
    const marker = path.join(w.dir, 'running');
    // The command records the file it sees, then sleeps past the TERM.
    const command = `require('fs').writeFileSync(${jsPath(marker)}, require('fs').readFileSync('src/x.js'));`
      + ' setTimeout(() => {}, 5000);';
    const res = await termMidRun(t, w, ['--live', 'src/x.js', '--', 'node', '-e', command], marker);
    assert.strictEqual(fs.readFileSync(marker, 'utf8'), 'module.exports = 1;\n', 'the snapshot\'s version was live when TERM came');
    assert.strictEqual(res.code, 143, `exit 143: ${JSON.stringify({ code: res.code, signal: res.signal })} ${res.said}`);
    assertRestored(w, 'src/x.js', before);
    cleanup(w.dir);
  });

  test('--live naming the repo root: exit 2 with the refusal, never a verdict, the live tree unchanged', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    const tree = treeOf(w.repo);
    const { code, out, err } = runScript(w, ['--live', '.', '--', 'node', 'tests/x.test.js']);
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.ok(!out.includes('red-proof: red') && !out.includes('red-proof: green'), `no verdict: ${out}`);
    assert.strictEqual(lines(err).pop(), 'red-proof: --live cannot swap the repo root; name the source paths', `the last stderr line: ${err}`);
    assert.deepStrictEqual(treeOf(w.repo), tree, 'no file in the live tree added, removed or altered');
    cleanup(w.dir);
  });

  test('--live with a node test file the repo lacks: exit 2, naming it, the file back', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    const before = liveState(w, 'src/x.js');
    const { code, out, err } = runScript(w, ['--live', 'src/x.js', '--', 'node', '--test', 'nope.test.js']);
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.ok(!out.includes('red-proof: red'), `no verdict: ${out}`);
    assert.strictEqual(lines(err).pop(), 'red-proof: test file not in the repo: nope.test.js', `the last stderr line: ${err}`);
    assertRestored(w, 'src/x.js', before);
    cleanup(w.dir);
  });

  test('--live with a named path that cannot be put back: exit 2 naming it, the run folder kept with its live version', {
    skip: skipWithoutModes('a read-only folder does not stop the removal'),
  }, () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    // The command locks src/ against the put-back, then passes.
    const command = `require('fs').chmodSync('src', 0o555);`;
    let res;
    try {
      res = runScript(w, ['--live', 'src/x.js', '--', 'node', '-e', command]);
    } finally {
      fs.chmodSync(path.join(w.repo, 'src'), 0o755);
    }
    const { code, out, err } = res;
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.match(err, /^red-proof: could not put src\/x\.js back/m, `the line naming src/x.js: ${err}`);
    const runs = runFolders(homeOf(w));
    assert.strictEqual(runs.length, 1, `one run folder kept: ${runs}`);
    assert.strictEqual(fs.readFileSync(path.join(proofBase(homeOf(w)), runs[0], 'live', 'src', 'x.js'), 'utf8'), 'module.exports = 2;\n', 'the live version is in the kept folder');
    cleanup(w.dir);
  });

  test('--live --head whose run folder holds a link that will not unlink: green, exit 1, nothing said beside the verdict, the file back, <run>.gone stays with no live/ in it and the sweep takes it a day on', {
    skip: skipWithoutModes('a folder without write permission still lets its link go'),
  }, async (t) => {
    const w = mkWorld();
    w.write('src/x.js', 'module.exports = 2;\n');
    const before = liveState(w, 'src/x.js');
    const outside = path.join(w.dir, 'outside');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'a.txt'), 'a\n');
    // The command leaves a link in a folder of the run folder it then locks, and passes.
    const command = [
      "const fs = require('fs'), path = require('path');",
      "const locked = path.join(path.dirname(process.env.WORKKIT_TEST_SUMMARY), 'locked');",
      'fs.mkdirSync(locked);',
      `fs.symlinkSync(${jsPath(outside)}, path.join(locked, 'l'), 'dir');`,
      'fs.chmodSync(locked, 0o555);',
    ].join(' ');
    let res;
    let run;
    try {
      res = runScript(w, ['--live', '--head', 'src/x.js', '--', 'node', '-e', command]);
      run = await stuckRun(t, homeOf(w));
    } finally {
      unlockRuns(homeOf(w), 'locked');
    }
    const { code, out, err } = res;
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.deepStrictEqual([out, err], ['red-proof: green: the tests pass without src/x.js\n', ''], 'the verdict is all it says');
    assertRestored(w, 'src/x.js', before);
    assert.deepStrictEqual(fs.readdirSync(run).filter((name) => name === 'live'), [], 'the kept folder holds no live/');
    fs.utimesSync(run, daysAgo(2), daysAgo(2));
    kitUnder(w.env, 'proof-dir.js', 'proofDir', [[]]);
    assert.strictEqual(fs.existsSync(run), false, 'the sweep removed the kept folder a day on');
    assert.strictEqual(fs.readFileSync(path.join(outside, 'a.txt'), 'utf8'), 'a\n', 'the linked folder outside is whole');
    cleanup(w.dir);
  });

  test('--live whose stdout reader has closed: exit 2, the live tree as it was, no run folder left', async (t) => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    const before = liveState(w, 'src/x.js');
    const res = await closedReader(t, w, ['--live', 'src/x.js', '--', 'node', '-e', LOUD_FAIL]);
    assert.strictEqual(res.code, 2, `the proof's own exit 2: ${JSON.stringify({ code: res.code, signal: res.signal })} ${res.err}`);
    assert.strictEqual(lines(res.err).pop(), STDOUT_CLOSED, `the last stderr line: ${res.err}`);
    assertRestored(w, 'src/x.js', before);
    assert.deepStrictEqual(runFolders(homeOf(w)), [], 'no run folder left');
    cleanup(w.dir);
  });
});

describe('proof red: a closed stdout in the copy mode', () => {
  test('the copy mode whose stdout reader has closed: exit 2, the worktree and the run folder gone', async (t) => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    const res = await closedReader(t, w, ['src/x.js', '--', 'node', '-e', LOUD_FAIL]);
    assert.strictEqual(res.code, 2, `the proof's own exit 2: ${JSON.stringify({ code: res.code, signal: res.signal })} ${res.err}`);
    assert.strictEqual(lines(res.err).pop(), STDOUT_CLOSED, `the last stderr line: ${res.err}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });
});

describe('proof red: a signal in the copy mode', () => {
  test('a TERM to the script mid-run: the command gone, the worktree and the run folder gone, the call ended by TERM, proof/ empty soon after', {
    skip: skipWithoutCaughtSignal(),
  }, async (t) => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    const marker = path.join(w.dir, 'running');
    // The command records its pid, then lives on past the TERM unless it is ended.
    const command = `require('fs').writeFileSync(${jsPath(marker)}, String(process.pid)); setTimeout(() => {}, 30000);`;
    const res = await termMidRun(t, w, ['src/x.js', '--', 'node', '-e', command], marker);
    const commandPid = pidIn(marker);
    try {
      assert.strictEqual(res.signal, 'SIGTERM', `ended by TERM: ${JSON.stringify({ code: res.code, signal: res.signal })} ${res.said}`);
      assert.strictEqual(alive(commandPid), false, `the command ${commandPid} is gone once the proof has ended`);
      assertNoWorktree(w);
      await proofEmptied(t, homeOf(w));
    } finally {
      if (alive(commandPid)) process.kill(commandPid, 'SIGKILL');
    }
    cleanup(w.dir);
  });
});

describe('proof red: the run folder', () => {
  for (const [mode, flags] of [['the copy mode', []], ['--head', ['--head']], ['--live', ['--live']]]) {
    test(`${mode}: the run folder is one folder under <HOME>/.cache/workkit/proof, no red-proof.* in TMPDIR, gone at the exit with the worktree, proof/ empty soon after`, async (t) => {
      const w = mkWorld();
      takeSnapshot(w);
      w.write('src/x.js', 'module.exports = 2;\n');
      const { out, err } = runScript(w, [...flags, 'src/x.js', '--', 'node', '-e', WHERE(w)]);
      const runs = JSON.parse(field(out, 'runs') || 'null');
      assert.strictEqual(runs?.length, 1, `one six-character run folder under proof/ while the command ran: ${out}${err}`);
      assert.match(runs[0], /^[^/\\]{6}$/, `one six-character run folder under proof/ while the command ran: ${out}${err}`);
      const tmp = JSON.parse(field(out, 'tmp') || 'null');
      assert.ok(Array.isArray(tmp) && !tmp.some((name) => name.startsWith('red-proof.')), `no red-proof.* in TMPDIR while the command ran: ${out}`);
      if (mode !== '--live') {
        const rel = path.relative(path.join(fs.realpathSync(proofBase(homeOf(w))), runs[0]), field(out, 'cwd'));
        assert.ok(rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel), `the command ran in a copy inside the run folder: ${out}`);
      }
      assertNoWorktree(w);
      await proofEmptied(t, homeOf(w));
      cleanup(w.dir);
    });
  }

  // A command printing the home it was handed (HOME as given; the real paths of HOME, USERPROFILE and
  // os.homedir(), null for none), npm's script shell it was handed (null for none) and which of
  // WORKKIT_USER_DIR and WORKKIT_CLAUDE_HOME it was handed.
  const ENV_SEEN = [
    "const fs = require('fs'), os = require('os');",
    'const real = (p) => (p && fs.existsSync(p) ? fs.realpathSync(p) : null);',
    "console.log('home', JSON.stringify({ raw: process.env.HOME, HOME: real(process.env.HOME), USERPROFILE: real(process.env.USERPROFILE), homedir: real(os.homedir()) }));",
    "console.log('shell', JSON.stringify(process.env.npm_config_script_shell ?? null));",
    "console.log('vars', JSON.stringify(['WORKKIT_USER_DIR', 'WORKKIT_CLAUDE_HOME'].filter((k) => k in process.env)));",
  ].join(' ');

  test('the copy mode\'s command runs with its home in proof/<six>/home, never the caller\'s, gone after; the caller\'s WORKKIT_USER_DIR and WORKKIT_CLAUDE_HOME never reach it', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    const callerClaude = path.join(homeOf(w), 'caller-claude');
    fs.mkdirSync(callerClaude);
    const { out, err } = runScript(w, ['src/x.js', '--', 'node', '-e', ENV_SEEN], w.repo, { ...w.env, WORKKIT_USER_DIR: w.workflowHome, WORKKIT_CLAUDE_HOME: callerClaude });
    assert.deepStrictEqual(JSON.parse(field(out, 'vars') || 'null'), [], `neither kit variable reaches the command: ${out}${err}`);
    const seen = JSON.parse(field(out, 'home') || 'null');
    const rel = path.relative(fs.realpathSync(proofBase(homeOf(w))), seen?.HOME || '').split(path.sep);
    assert.strictEqual(rel.length, 2, `HOME is proof/<six>/home: ${out}${err}`);
    assert.match(rel[0], /^[^/\\]{6}$/, `HOME is proof/<six>/home: ${out}${err}`);
    assert.strictEqual(rel[1], 'home', `HOME is proof/<six>/home: ${out}${err}`);
    assert.strictEqual(seen.USERPROFILE, seen.HOME, 'USERPROFILE is the same folder');
    assert.strictEqual(seen.homedir, seen.HOME, 'os.homedir() is the same folder');
    assert.notStrictEqual(seen.HOME, fs.realpathSync(homeOf(w)), 'not the caller\'s');
    assert.strictEqual(fs.existsSync(seen.raw), false, 'gone after the run');
    cleanup(w.dir);
  });

  test('the copy mode\'s command finds a default keychain of its own, in proof/<six>/home/Library/Keychains', {
    skip: process.platform !== 'darwin' && 'a keychain is macOS only',
  }, () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    const reads = [
      `const said = require(${jsPath(RUN_JS)}).spawnSync('/usr/bin/security', ['default-keychain'], { encoding: 'utf8' }).stdout;`,
      "console.log('keychain', said.trim() && require('fs').realpathSync(JSON.parse(said)));",
    ].join(' ');
    const { out, err } = runScript(w, ['src/x.js', '--', 'node', '-e', reads]);
    const rel = path.relative(fs.realpathSync(proofBase(homeOf(w))), field(out, 'keychain'));
    assert.match(rel, /^[^/]{6}\/home\/Library\/Keychains\/proof\.keychain-db$/, `the run's own keychain: ${out}${err}`);
    cleanup(w.dir);
  });

  test('a --live command\'s HOME is the caller\'s', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    const { out, err } = runScript(w, ['--live', 'src/x.js', '--', 'node', '-e', ENV_SEEN]);
    const seen = JSON.parse(field(out, 'home') || 'null');
    assert.strictEqual(seen?.raw, w.env.HOME, `the caller's HOME as it was handed: ${out}${err}`);
    cleanup(w.dir);
  });

  test('a run folder whose home cannot be made (a file in its place): exit 2 with could not make a home in <dir>, the command never started', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', '-e', ENV_SEEN], w.repo, { ...w.env, ...homeBlocked(homeOf(w)) });
    assert.strictEqual(code, 2, `a stop, got ${code}: ${out}${err}`);
    const line = lines(err).find((l) => l.startsWith('red-proof: could not make a home in ')) || '';
    const named = line.slice('red-proof: could not make a home in '.length);
    assert.strictEqual(line !== '' && fs.realpathSync(path.dirname(named)) === fs.realpathSync(proofBase(homeOf(w))), true, `the line names a run folder under proof/: ${out}${err}`);
    assert.strictEqual(field(out, 'home'), '', `the command never started: ${out}`);
    assertNoWorktree(w);
    cleanup(w.dir);
  });

  // An npm in the copy runs its script with plain sh, as in `workkit prove`, so no configured wrapper is needed there.
  test('the copy mode\'s command is handed the sh on PATH as npm\'s script shell, a --live command the caller\'s', () => {
    const w = mkWorld();
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    const env = { ...w.env, npm_config_script_shell: path.join(w.dir, 'caller-shell') };
    const copy = runScript(w, ['src/x.js', '--', 'node', '-e', ENV_SEEN], w.repo, env);
    const shell = JSON.parse(field(copy.out, 'shell') || 'null');
    assert.strictEqual(typeof shell, 'string', `the copy's command names an existing sh: ${copy.out}${copy.err}`);
    assert.match(path.basename(shell), /^sh(\.exe)?$/i, `the copy's command names an existing sh: ${copy.out}${copy.err}`);
    assert.ok(fs.statSync(shell).isFile(), `the copy's command names an existing sh: ${copy.out}${copy.err}`);
    const live = runScript(w, ['--live', 'src/x.js', '--', 'node', '-e', ENV_SEEN], w.repo, env);
    assert.strictEqual(JSON.parse(field(live.out, 'shell') || 'null'), env.npm_config_script_shell, `the --live command keeps the caller's: ${live.out}${live.err}`);
    cleanup(w.dir);
  });

  test('a run folder under proof/ changed over a day ago is removed by the next run, one changed within the day is left', () => {
    const w = mkWorld();
    takeSnapshot(w);
    plantRun(homeOf(w), 'stale1', 2);
    plantRun(homeOf(w), 'fresh1', 1 / 24);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', TEST_OF(2));
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js']);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(lines(out).pop(), 'red-proof: red', `the last stdout line: ${out}`);
    assert.deepStrictEqual(runFolders(homeOf(w)), ['fresh1'], 'the stale folder removed, the fresh one and nothing else left');
    cleanup(w.dir);
  });

  test('a run folder changed two days ago holding live/ (a --live run it could not restore) survives the next run, one without it is removed', () => {
    const w = mkWorld();
    takeSnapshot(w);
    plantRun(homeOf(w), 'kept1', 2, 'live/x');
    plantRun(homeOf(w), 'stale1', 2);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', TEST_OF(2));
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js']);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.deepStrictEqual(runFolders(homeOf(w)), ['kept1'], 'the folder holding live/ left, the other stale one removed');
    assert.ok(fs.existsSync(path.join(proofBase(homeOf(w)), 'kept1', 'live', 'x')), 'the kept live file is still there');
    cleanup(w.dir);
  });

  test('a proof/ no run folder can be made in: exit 2 with the could-not-make line, never a verdict', () => {
    const w = mkWorld();
    takeSnapshot(w);
    fs.mkdirSync(path.dirname(proofBase(homeOf(w))), { recursive: true });
    fs.writeFileSync(proofBase(homeOf(w)), '');
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', TEST_OF(2));
    const { code, out, err } = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js']);
    assert.strictEqual(code, 2, `exit 2: ${out}${err}`);
    assert.ok(!out.includes('red-proof: red') && !out.includes('red-proof: green'), `no verdict: ${out}`);
    const last = lines(err).pop() || '';
    assert.ok(last.startsWith('red-proof: could not make a run folder under ') && last.endsWith('.cache/workkit/proof'), `the last stderr line names the folder: ${err}`);
    cleanup(w.dir);
  });
});

describe('proof red: a removal that follows links', () => {
  test('a command that took write permission off the copy\'s node_modules: red, exit 0, no line of the proof\'s but the verdict, <run>.gone stays, the live node_modules whole', {
    skip: skipWithoutModes('a folder without write permission still lets its link go'),
  }, async (t) => {
    const w = mkWorld();
    w.write('package.json', `${JSON.stringify({ name: 'root', private: true })}\n`);
    w.git('add', '-A');
    w.git('commit', '-q', '-m', 'root package');
    w.write('node_modules/tiny/index.js', 'module.exports = 5;\n');
    takeSnapshot(w);
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('tests/x.test.js', `require('fs').chmodSync(require('path').join(__dirname, '..', 'node_modules'), 0o555);\n${TEST_OF(2)}`);
    let res;
    try {
      res = runScript(w, ['src/x.js', '--', 'node', 'tests/x.test.js'], w.repo, { ...w.env, ...followingRemoval() });
      await stuckRun(t, homeOf(w));
    } finally {
      unlockRuns(homeOf(w));
    }
    const { code, out, err } = res;
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.deepStrictEqual(lines(`${out}${err}`).filter((l) => l.startsWith('red-proof: ')), ['red-proof: red'], `the verdict is all the proof says: ${out}${err}`);
    assert.strictEqual(fs.readFileSync(path.join(w.repo, 'node_modules', 'tiny', 'index.js'), 'utf8'), 'module.exports = 5;\n', 'the live node_modules/tiny/index.js is still there');
    cleanup(w.dir);
  });

  test('a named package folder the snapshot lacks, the claim having removed its tracked files: the live packages/a/node_modules/dep/index.js still there', async (t) => {
    const w = mkWorkspaces();
    // The take finds no packages/a at all; its node_modules is back in the live tree by the proof.
    const live = path.join(w.repo, 'packages', 'a');
    const aside = path.join(w.dir, 'a-modules');
    fs.renameSync(path.join(live, 'node_modules'), aside);
    fs.rmSync(live, { recursive: true });
    takeSnapshot(w);
    fs.mkdirSync(live);
    fs.renameSync(aside, path.join(live, 'node_modules'));
    runScript(w, ['packages/a', '--', 'node', 'tests/a.test.js'], w.repo, { ...w.env, ...followingRemoval() });
    await proofEmptied(t, homeOf(w));
    assert.strictEqual(fs.readFileSync(path.join(w.repo, 'packages', 'a', 'node_modules', 'dep', 'index.js'), 'utf8'), 'module.exports = 7;\n', 'the live dep is still there');
    assertNoWorktree(w);
    cleanup(w.dir);
  });
});
