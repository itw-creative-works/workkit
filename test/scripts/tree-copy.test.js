// Tests for workflow/lib/tree-copy.js, the Node home of a tree copy: copyTree with `only`, a copy equal to its source on every platform (links
// kept as links, modes and times kept, no `cp` started), one into a folder that is there; fillCopy, each package's node_modules a real folder of
// links to the live repo's entries, a workspace link pointed into the copy; heldModules; worktreeAdd, checkOutMissing and removeRun on a real
// scratch repo, its prune dropping a swept copy's entry, a removal that follows links keeping every file the copy's links reach, and one whose
// link will not unlink leaving `<run>.gone`.
// And the parts of it in files of their own: cloneAll (clone.js), a Mac's copy of a whole folder in one call; removeCopy (remove-copy.js) of a copy
// that is itself a link, of one whose link will not unlink and of one holding a file locked in Finder; removeSoon (remove-later.js).
// The whole copy a take makes is test/hooks/workflow-snapshot.test.js's, through the snapshot command.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, needs, SPAWN_TIMEOUT,
} = require('../lib/harness');
const {
  IS_WINDOWS, homeEnv, samePath, skipWithoutFileLink, skipWithoutModes, stubToolJs, pathWith, spawnSync,
} = require('../lib/platform');
const { recordArgvJs, readArgv } = require('../lib/argv-log');
const { followingRemoval } = require('../lib/link-follow');
const { underEnv } = require('../lib/under-env');
const { kitUnder } = require('../lib/kit-under');
const { escapeRegex } = require('../../hooks/mods/text.js');
const { mkRepo } = require('../lib/git-repo');
const { treeOf, takeSnapshot } = require('../lib/red-snapshot');
const { removalOver } = require('../lib/workflow-home');

// A scratch home and machine folder for this process, set before tree-copy.js loads, so
// the kit's own paths and git's ignore rules are this suite's own, never the machine's.
const HOME = mkTmp('tree-copy-home-');
Object.assign(process.env, homeEnv(HOME, { WORKKIT_USER_DIR: path.join(HOME, '.workkit') }));
delete process.env.XDG_CONFIG_HOME;

const {
  copyTree, fillCopy, fillIgnored, heldModules, checkOutMissing, worktreeAdd, removeRun,
} = require('../../workflow/lib/tree-copy');
const { cloneAll } = require('../../workflow/lib/clone');
const { removeCopy } = require('../../workflow/lib/remove-copy');
const { removeSoon } = require('../../workflow/lib/remove-later');

/** A fresh empty folder to copy into. */
const emptyDest = () => mkTmp('tree-copy-dest-');

/** Where `p` resolves, links followed, with forward slashes. */
const real = (p) => fs.realpathSync(p).replace(/\\/g, '/');

/** Whether `p` is a real folder, no link. */
const realFolder = (p) => {
  const st = fs.lstatSync(p);
  return st.isDirectory() && !st.isSymbolicLink();
};

/** Each file under `root`, or with `every` each entry, by its path: its permission bits and its modified time, to the millisecond. */
const modesAndTimes = (root, { every = false } = {}) => Object.fromEntries(Object.entries(treeOf(root))
  .filter(([, kind]) => every || kind.startsWith('file '))
  .map(([rel]) => {
    const st = fs.lstatSync(path.join(root, rel));
    return [rel, { mode: (st.mode & 0o777).toString(8), mtime: Math.round(st.mtimeMs) }];
  }));

/** The paths `git worktree list` holds for the world's repo, in its order. */
const worktrees = (w) => w.git('worktree', 'list', '--porcelain').split('\n')
  .filter((line) => line.startsWith('worktree ')).map((line) => line.slice('worktree '.length));

/** removeRun of the world's worktree at `dest`, which is its own run folder: the lines it says. */
const removed = (w, dest) => {
  const said = [];
  removeRun(w.repo, { tmp: dest, copy: dest }, (line) => said.push(line));
  return said;
};

describe('copyTree', () => {
  test('with only: just the named paths, a named package folder without its node_modules', async () => {
    const w = mkRepo('tree-copy-only-', {
      '.gitignore': 'node_modules/\n',
      'src/x.js': 'module.exports = 1;\n',
      'docs/readme.md': 'docs\n',
      'pkg/package.json': '{"name":"pkg"}\n',
      'pkg/index.js': 'module.exports = 2;\n',
    }, undefined, { optIn: false });
    w.write('pkg/node_modules/dep/index.js', 'module.exports = 7;\n');
    w.write('node_modules/top/index.js', 'module.exports = 8;\n');
    const dest = emptyDest();
    await copyTree(w.repo, w.repo, dest, ['src', 'pkg']);
    assert.deepStrictEqual(treeOf(dest), {
      src: 'dir',
      [path.join('src', 'x.js')]: 'file module.exports = 1;\n',
      pkg: 'dir',
      [path.join('pkg', 'index.js')]: 'file module.exports = 2;\n',
      [path.join('pkg', 'package.json')]: 'file {"name":"pkg"}\n',
    });
  });

  // Each link sorts before its target, so a copy that types a link by looking at
  // a target not yet copied would guess; a folder link typed as a file reads as nothing.
  test('a folder link and a file link come over as links with their targets, each read through to its target', {
    skip: skipWithoutFileLink(),
  }, async () => {
    const src = mkTmp('tree-copy-links-');
    fs.mkdirSync(path.join(src, 'real'));
    fs.writeFileSync(path.join(src, 'real', 'a.txt'), 'a\n');
    fs.symlinkSync('real', path.join(src, 'a-dirlink'), 'dir');
    fs.symlinkSync(path.join('real', 'a.txt'), path.join(src, 'a-filelink'), 'file');
    const dest = emptyDest();
    await copyTree(src, src, dest);
    for (const [name, target] of [['a-dirlink', 'real'], ['a-filelink', 'real/a.txt']]) {
      assert.strictEqual(fs.lstatSync(path.join(dest, name)).isSymbolicLink(), true, `${name} is a link in the copy`);
      assert.strictEqual(fs.readlinkSync(path.join(dest, name)).replace(/\\/g, '/'), target, `${name}'s target`);
    }
    assert.deepStrictEqual(fs.readdirSync(path.join(dest, 'a-dirlink')), ['a.txt'], 'the folder link lists its target\'s entry');
    assert.strictEqual(fs.readFileSync(path.join(dest, 'a-filelink'), 'utf8'), 'a\n', 'the file link reads its target');
  });

  // A read-only file and a group-run one differ from a fresh file's mode on every platform,
  // and an old whole-second time from the moment of the copy.
  test('a copied tree equals its source: a dangling link kept as a link, each file\'s mode and time kept, and no cp started', {
    skip: skipWithoutFileLink(),
  }, async () => {
    const src = mkTmp('tree-copy-same-');
    const old = new Date('2020-01-02T03:04:05Z');
    fs.mkdirSync(path.join(src, 'bin'));
    fs.writeFileSync(path.join(src, 'bin', 'run'), 'run\n');
    fs.chmodSync(path.join(src, 'bin', 'run'), 0o750);
    fs.writeFileSync(path.join(src, 'notes.txt'), 'kept\n');
    fs.utimesSync(path.join(src, 'bin', 'run'), old, old);
    fs.utimesSync(path.join(src, 'notes.txt'), old, old);
    fs.chmodSync(path.join(src, 'notes.txt'), 0o444);
    fs.symlinkSync(path.join('bin', 'run'), path.join(src, 'run-link'), 'file');
    fs.symlinkSync('gone', path.join(src, 'dangling'), 'file');
    const bin = mkTmp('tree-copy-bin-');
    const log = path.join(bin, 'cp.log');
    stubToolJs(bin, 'cp', recordArgvJs(JSON.stringify(log)));
    const dest = emptyDest();
    await underEnv({ PATH: pathWith(bin) }, () => copyTree(src, src, dest));
    assert.deepStrictEqual(readArgv(log), [], 'no cp was started');
    assert.strictEqual(fs.lstatSync(path.join(dest, 'dangling')).isSymbolicLink(), true, 'the dangling link is a link in the copy');
    assert.deepStrictEqual(treeOf(dest), treeOf(src), 'every entry, link target and file text as the source has it');
    assert.deepStrictEqual(modesAndTimes(dest), modesAndTimes(src), 'every file\'s mode and modified time as the source has them');
  });

  // A FIFO opened for its text waits for a writer that never comes, so a copy
  // that read it would never end.
  test('a FIFO in the source tree is left out, and the copy still ends with the rest', {
    skip: (IS_WINDOWS && 'Windows has no FIFO in a folder') || needs('mkfifo'),
  }, async () => {
    const src = mkTmp('tree-copy-fifo-');
    fs.writeFileSync(path.join(src, 'kept.txt'), 'kept\n');
    fs.mkdirSync(path.join(src, 'sub'));
    fs.writeFileSync(path.join(src, 'sub', 'too.txt'), 'kept too\n');
    const made = spawnSync('mkfifo', [path.join(src, 'pipe'), path.join(src, 'sub', 'pipe')], { encoding: 'utf8' });
    assert.strictEqual(made.status, 0, `mkfifo made the FIFOs: ${made.stderr}`);
    const dest = emptyDest();
    await copyTree(src, src, dest);
    // Names first: reading a copied FIFO's text would wait and never fail.
    assert.deepStrictEqual(fs.readdirSync(dest, { recursive: true }).sort(), ['kept.txt', 'sub', path.join('sub', 'too.txt')], 'the files copied, neither FIFO');
    assert.deepStrictEqual(treeOf(dest), { 'kept.txt': 'file kept\n', sub: 'dir', [path.join('sub', 'too.txt')]: 'file kept too\n' }, 'each copied file holds its text');
  });

  test('into a folder that holds one of the source\'s folders with a file of its own: that file and the source\'s are both there after', async () => {
    const src = mkTmp('tree-copy-into-');
    fs.mkdirSync(path.join(src, 'shared'));
    fs.writeFileSync(path.join(src, 'shared', 'theirs.txt'), 'the source\'s\n');
    fs.writeFileSync(path.join(src, 'beside.txt'), 'beside\n');
    const dest = emptyDest();
    fs.mkdirSync(path.join(dest, 'shared'));
    fs.writeFileSync(path.join(dest, 'shared', 'own.txt'), 'its own\n');
    await copyTree(src, src, dest);
    assert.deepStrictEqual(treeOf(dest), {
      'beside.txt': 'file beside\n',
      shared: 'dir',
      [path.join('shared', 'own.txt')]: 'file its own\n',
      [path.join('shared', 'theirs.txt')]: 'file the source\'s\n',
    });
  });
});

describe('cloneAll', { skip: process.platform !== 'darwin' && 'a folder is cloned in one call on macOS only' }, () => {
  // A quote, a space and a letter past ASCII, any of which a path handed on as a command's text would lose.
  const ODD = 'it\'s an "é".txt';

  /** A folder holding every kind of entry a copy keeps, each with an old time of its own. */
  const everyKind = () => {
    const src = mkTmp('tree-copy-clone-');
    fs.mkdirSync(path.join(src, 'empty'));
    fs.mkdirSync(path.join(src, 'sub', 'deep'), { recursive: true });
    fs.writeFileSync(path.join(src, 'notes.txt'), 'kept\n');
    fs.writeFileSync(path.join(src, 'run'), 'run\n');
    fs.chmodSync(path.join(src, 'run'), 0o750);
    fs.writeFileSync(path.join(src, ODD), 'odd\n');
    fs.writeFileSync(path.join(src, 'sub', 'deep', ODD), 'odd and deep\n');
    fs.symlinkSync('notes.txt', path.join(src, 'relative'));
    fs.symlinkSync(path.join(src, 'sub'), path.join(src, 'absolute'));
    fs.symlinkSync('gone', path.join(src, 'dangling'));
    Object.keys(treeOf(src)).forEach((rel, i) => {
      const old = new Date(Date.UTC(2020, 0, 2, 3, 4, 5, 678) + i * 1111);
      fs.lutimesSync(path.join(src, rel), old, old);
    });
    return src;
  };

  test('every kind of entry, in a folder cloned whole and handed over one by one: none left to copy, and each copy has the source\'s kinds, texts, modes, link targets and times, the folders\' too', () => {
    const src = everyKind();
    const dest = emptyDest();
    const [whole, each] = ['whole', 'each'].map((name) => path.join(dest, name));
    fs.mkdirSync(each);
    const pairs = [[src, whole], ...fs.readdirSync(src).map((name) => [path.join(src, name), path.join(each, name)])];
    assert.deepStrictEqual(cloneAll(pairs), [], 'nothing is left to copy');
    for (const copy of [whole, each]) {
      assert.deepStrictEqual(treeOf(copy), treeOf(src), `${path.basename(copy)}: every entry, link target and file text`);
      assert.deepStrictEqual(modesAndTimes(copy, { every: true }), modesAndTimes(src, { every: true }), `${path.basename(copy)}: every entry's mode and time`);
    }
  });

  test('a write to the source after the clone does not show in the copy, nor one to the copy in the source', () => {
    const src = mkTmp('tree-copy-clone-');
    fs.writeFileSync(path.join(src, 'a.txt'), 'a\n');
    fs.writeFileSync(path.join(src, 'b.txt'), 'b\n');
    const copy = path.join(emptyDest(), 'copy');
    assert.deepStrictEqual(cloneAll([[src, copy]]), [], 'the folder is cloned');
    fs.appendFileSync(path.join(src, 'a.txt'), 'later\n');
    fs.appendFileSync(path.join(copy, 'b.txt'), 'later\n');
    assert.deepStrictEqual(treeOf(copy), { 'a.txt': 'file a\n', 'b.txt': 'file b\nlater\n' }, 'the copy has its own write alone');
    assert.deepStrictEqual(treeOf(src), { 'a.txt': 'file a\nlater\n', 'b.txt': 'file b\n' }, 'the source has its own write alone');
  });

  test('a folder made in the source, and one removed from it, right after the clone: the copy is the source as it was', () => {
    const src = mkTmp('tree-copy-clone-');
    fs.mkdirSync(path.join(src, 'sub', 'old'), { recursive: true });
    const copy = path.join(emptyDest(), 'copy');
    // Another chat's build, at the moment the clone is made: the kit's own starter, which clone.js loads after it is wrapped.
    const res = spawnSync(process.execPath, ['-e', [
      'const fs = require("fs");',
      `const kit = require(${JSON.stringify(require.resolve('../../workflow/lib/run'))});`,
      'const { spawnSync } = kit;',
      'const [src, copy] = process.argv.slice(1);',
      'kit.spawnSync = (...call) => { const res = spawnSync(...call); fs.mkdirSync(`${src}/sub/new`); fs.rmdirSync(`${src}/sub/old`); return res; };',
      `console.log(JSON.stringify(require(${JSON.stringify(require.resolve('../../workflow/lib/clone'))}).cloneAll([[src, copy]])));`,
    ].join('\n'), src, copy], { encoding: 'utf8' });
    assert.strictEqual(res.status, 0, res.stderr);
    assert.strictEqual(res.stdout.trim(), '[]', 'nothing is left to copy');
    assert.deepStrictEqual(treeOf(copy), { sub: 'dir', [path.join('sub', 'old')]: 'dir' });
  });

  test('a pair whose place is taken and one whose source is missing are answered back, the taken place as it was, the pair beside them cloned', () => {
    const src = mkTmp('tree-copy-clone-');
    fs.writeFileSync(path.join(src, 'a.txt'), 'a\n');
    const dest = emptyDest();
    fs.mkdirSync(path.join(dest, 'taken'));
    fs.writeFileSync(path.join(dest, 'taken', 'own.txt'), 'own\n');
    const taken = [src, path.join(dest, 'taken')];
    const missing = [path.join(src, 'gone'), path.join(dest, 'gone')];
    assert.deepStrictEqual(cloneAll([taken, missing, [src, path.join(dest, 'free')]]), [taken, missing], 'the two pairs still to copy');
    assert.deepStrictEqual(treeOf(dest), {
      free: 'dir',
      [path.join('free', 'a.txt')]: 'file a\n',
      taken: 'dir',
      [path.join('taken', 'own.txt')]: 'file own\n',
    });
  });
});

/**
 * A workspaces repo: packages/a (`@scope/a`, with cli.js) behind the relative link
 * node_modules/@scope/a, the plain packages node_modules/dep and node_modules/@scope/b,
 * and packages/a's own node_modules/inner; every node_modules ignored.
 */
const mkWorkspaces = () => {
  const w = mkRepo('tree-copy-fill-', {
    'package.json': `${JSON.stringify({ name: 'root', private: true, workspaces: ['packages/*'] })}\n`,
    '.gitignore': 'node_modules/\n',
    'packages/a/package.json': '{"name":"@scope/a"}\n',
    'packages/a/cli.js': 'module.exports = 1;\n',
    'src/x.js': 'module.exports = 1;\n',
  });
  w.write('node_modules/dep/cli.js', 'module.exports = 7;\n');
  w.write('node_modules/@scope/b/index.js', 'module.exports = 8;\n');
  w.write('packages/a/node_modules/inner/index.js', 'module.exports = 9;\n');
  fs.symlinkSync(path.join('..', '..', 'packages', 'a'), path.join(w.repo, 'node_modules', '@scope', 'a'), 'dir');
  return w;
};

/** The world's snapshot tree filled into a fresh folder: the folder. */
const filled = async (w) => {
  const tree = path.join(takeSnapshot(w), 'tree');
  const dest = emptyDest();
  await fillCopy(tree, w.repo, dest);
  return dest;
};

describe('fillCopy', () => {
  test('each package\'s node_modules a real folder whose entries are the live repo\'s, a scope filled one level down, the workspace link pointed into the copy', async () => {
    const w = mkWorkspaces();
    const dest = await filled(w);
    const at = (...parts) => path.join(dest, ...parts);
    assert.strictEqual(fs.readFileSync(at('src', 'x.js'), 'utf8'), 'module.exports = 1;\n', 'the tree copied');
    assert.strictEqual(realFolder(at('node_modules')), true, 'node_modules is a real folder');
    assert.strictEqual(real(at('node_modules', 'dep')), real(path.join(w.repo, 'node_modules', 'dep')), 'dep is the live repo\'s');
    assert.strictEqual(realFolder(at('node_modules', '@scope')), true, 'the scope is a real folder');
    assert.strictEqual(real(at('node_modules', '@scope', 'b')), real(path.join(w.repo, 'node_modules', '@scope', 'b')), '@scope/b is the live repo\'s');
    assert.strictEqual(real(at('node_modules', '@scope', 'a')), real(at('packages', 'a')), 'the workspace @scope/a is the copy\'s package');
    assert.strictEqual(realFolder(at('packages', 'a', 'node_modules')), true, 'packages/a/node_modules is a real folder');
    assert.strictEqual(real(at('packages', 'a', 'node_modules', 'inner')), real(path.join(w.repo, 'packages', 'a', 'node_modules', 'inner')), 'inner is the live repo\'s');
  });

  test('.bin filled one level down: a bin into the workspace runs the copy\'s file, any other the live one', { skip: skipWithoutFileLink() }, async () => {
    const w = mkWorkspaces();
    fs.mkdirSync(path.join(w.repo, 'node_modules', '.bin'));
    fs.symlinkSync(path.join('..', '@scope', 'a', 'cli.js'), path.join(w.repo, 'node_modules', '.bin', 'a-cli'), 'file');
    fs.symlinkSync(path.join('..', 'dep', 'cli.js'), path.join(w.repo, 'node_modules', '.bin', 'dep-cli'), 'file');
    const dest = await filled(w);
    assert.strictEqual(realFolder(path.join(dest, 'node_modules', '.bin')), true, '.bin is a real folder');
    assert.strictEqual(real(path.join(dest, 'node_modules', '.bin', 'a-cli')), real(path.join(dest, 'packages', 'a', 'cli.js')), 'a-cli runs the copy\'s cli.js');
    assert.strictEqual(real(path.join(dest, 'node_modules', '.bin', 'dep-cli')), real(path.join(w.repo, 'node_modules', 'dep', 'cli.js')), 'dep-cli runs the live one');
  });
});

describe('heldModules', () => {
  test('each node_modules beside a package.json git sees, tracked or untracked, that exists; none beside no package, an ignored one or a package without it', async () => {
    const w = mkRepo('tree-copy-held-', {
      '.gitignore': 'node_modules/\ncache/\n',
      'package.json': '{"name":"root"}\n',
      'pkg/package.json': '{"name":"pkg"}\n',
      'bare/package.json': '{"name":"bare"}\n',
    });
    w.write('loose/package.json', '{"name":"loose"}\n');
    w.write('cache/app/package.json', '{"name":"app"}\n');
    for (const rel of ['node_modules', 'pkg/node_modules', 'loose/node_modules', 'cache/app/node_modules', 'orphan/node_modules']) {
      w.write(`${rel}/x/index.js`, 'module.exports = 1;\n');
    }
    const root = real(w.repo);
    const held = (await heldModules(w.repo))
      .map((p) => path.relative(root, real(path.isAbsolute(p) ? p : path.join(w.repo, p))).replace(/\\/g, '/'))
      .sort();
    assert.deepStrictEqual(held, ['loose/node_modules', 'node_modules', 'pkg/node_modules']);
  });

  test('a folder in no git work tree holds none', async () => {
    const dir = mkTmp('tree-copy-nogit-');
    fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"x"}\n');
    fs.mkdirSync(path.join(dir, 'node_modules', 'x'), { recursive: true });
    assert.deepStrictEqual([...(await heldModules(dir))], []);
  });
});

describe('worktreeAdd, checkOutMissing and removeRun', () => {
  test('add: a worktree of HEAD at the folder, listed; removeRun past a change in it: at its return the folder gone from its place and the list back to one, nothing said', () => {
    const w = mkRepo('tree-copy-wt-', { 'src/x.js': 'module.exports = 1;\n' });
    const dest = path.join(mkTmp('tree-copy-wt-run-'), 'copy');
    worktreeAdd(w.repo, dest);
    const list = worktrees(w);
    assert.strictEqual(list.length === 2 && samePath(real(list[1]), real(dest), process.platform), true, `the list names the copy: ${list}`);
    assert.strictEqual(w.git('-C', dest, 'rev-parse', 'HEAD'), w.git('rev-parse', 'HEAD'), 'the copy is at HEAD');
    fs.writeFileSync(path.join(dest, 'stray.txt'), 'left in the copy\n');
    assert.deepStrictEqual(removed(w, dest), [], 'nothing is said');
    assert.strictEqual(fs.existsSync(dest), false, 'the copy is gone');
    assert.strictEqual(worktrees(w).length, 1, 'the list is back to one');
  });

  test('checkOutMissing over a filled worktree: a file it lacks is the commit\'s, one it holds stays as it is, one on the list stays missing, and git there reads both against the commit; a commit that is not there answers false', () => {
    const w = mkRepo('tree-copy-wt-', { 'src/x.js': 'x\n', 'src/y.js': 'y\n', 'src/z.js': 'z\n' }, undefined, { optIn: false });
    const dest = path.join(mkTmp('tree-copy-wt-run-'), 'copy');
    worktreeAdd(w.repo, dest);
    fs.mkdirSync(path.join(dest, 'src'));
    fs.writeFileSync(path.join(dest, 'src', 'x.js'), 'filled\n');
    assert.strictEqual(checkOutMissing(dest, 'HEAD', new Set(['src/y.js'])), true, 'the checkout is done');
    assert.deepStrictEqual(treeOf(path.join(dest, 'src')), { 'x.js': 'file filled\n', 'z.js': 'file z\n' });
    assert.deepStrictEqual(w.git('-C', dest, 'status', '--porcelain').split('\n').filter(Boolean), [' M src/x.js', ' D src/y.js'], 'git\'s own reading of the worktree');
    // In a node of its own, which keeps git's words on the failure out of this suite's output.
    assert.deepStrictEqual(kitUnder(process.env, 'tree-copy.js', 'checkOutMissing', [[dest, 'no-such-commit']]), [false], 'a commit git does not know');
  });

  test('removeRun in a repo that still lists the copy of a killed run the sweep has removed since: that entry goes too, the list back to one', () => {
    const w = mkRepo('tree-copy-wt-', { 'src/x.js': 'module.exports = 1;\n' });
    const kept = path.join(mkTmp('tree-copy-wt-kept-'), 'copy');
    const dest = path.join(mkTmp('tree-copy-wt-run-'), 'copy');
    worktreeAdd(w.repo, kept);
    worktreeAdd(w.repo, dest);
    removeCopy(path.dirname(kept));
    removed(w, dest);
    assert.strictEqual(worktrees(w).length, 1, `the swept copy's entry is pruned, the list back to one: ${worktrees(w)}`);
  });

  test('add over a folder git refuses: no worktree, and the failure is said', () => {
    const w = mkRepo('tree-copy-wt-', { 'src/x.js': 'module.exports = 1;\n' });
    const dest = mkTmp('tree-copy-wt-taken-');
    fs.writeFileSync(path.join(dest, 'there.txt'), 'already here\n');
    // The folder's name, not git's wording, so a git speaking another language still passes.
    assert.throws(() => worktreeAdd(w.repo, dest), { message: new RegExp(path.basename(dest)) }, 'the add throws with git\'s refusal naming the folder');
    assert.strictEqual(worktrees(w).length, 1, 'no worktree added');
  });

  /** A repo whose gitignored node_modules holds tiny/index.js, and `linked` ignored too. */
  const liveRepo = () => {
    const w = mkRepo('tree-copy-wt-', {
      'package.json': '{"name":"root","private":true}\n',
      '.gitignore': 'node_modules/\nlinked\n',
      'src/x.js': 'module.exports = 1;\n',
    }, undefined, { optIn: false });
    w.write('node_modules/tiny/index.js', 'module.exports = 5;\n');
    return w;
  };
  const TINY = (w) => path.join(w.repo, 'node_modules', 'tiny', 'index.js');

  /** A run folder in a scratch folder of its own, holding a worktree copy of the world's repo filled by fillIgnored: both. */
  const filledRun = (w) => {
    const run = path.join(mkTmp('tree-copy-run-'), 'run');
    const copy = path.join(run, 'copy');
    worktreeAdd(w.repo, copy);
    fillIgnored(w.repo, copy);
    return { run, copy };
  };

  test('removeRun of a filled copy, under a removal that follows links: the live node_modules/tiny/index.js and every file of a folder outside the repo, linked from a gitignored link the fill copied, are there once its files are gone', async (t) => {
    const w = liveRepo();
    const outside = mkTmp('tree-copy-outside-');
    fs.mkdirSync(path.join(outside, 'sub'));
    fs.writeFileSync(path.join(outside, 'a.txt'), 'a\n');
    fs.writeFileSync(path.join(outside, 'sub', 'b.txt'), 'b\n');
    fs.symlinkSync(outside, path.join(w.repo, 'linked'), 'junction');
    const { run, copy } = filledRun(w);
    assert.strictEqual(real(path.join(copy, 'node_modules', 'tiny')), real(path.join(w.repo, 'node_modules', 'tiny')), 'the fill linked tiny to the live repo');
    assert.strictEqual(real(path.join(copy, 'linked')), real(outside), 'the fill copied the link to the outside folder');
    await underEnv(followingRemoval(), () => removeRun(w.repo, { tmp: run, copy }, () => {}));
    await t.waitFor(() => assert.deepStrictEqual(fs.readdirSync(path.dirname(run)), [], 'the files are gone'), { timeout: SPAWN_TIMEOUT });
    assert.strictEqual(fs.readFileSync(TINY(w), 'utf8'), 'module.exports = 5;\n', 'the live node_modules/tiny/index.js is still there');
    assert.deepStrictEqual(treeOf(outside), {
      'a.txt': 'file a\n',
      sub: 'dir',
      [path.join('sub', 'b.txt')]: 'file b\n',
    }, 'every file in the outside folder is still there');
  });

  test('removeRun of a run whose copy holds a link that will not unlink, under a removal that follows links: at its return the run folder out of its place and the list back to one, nothing said, <run>.gone kept, the live node_modules/tiny/index.js whole', {
    skip: skipWithoutModes('a folder without write permission still lets its link go'),
  }, async (t) => {
    const w = liveRepo();
    const { run, copy } = filledRun(w);
    const gone = `${run}.gone`;
    fs.chmodSync(path.join(copy, 'node_modules'), 0o555);
    t.after(() => {
      const held = path.join(gone, 'copy', 'node_modules');
      if (fs.existsSync(held)) fs.chmodSync(held, 0o755);
    });
    const said = [];
    await underEnv(followingRemoval(), () => removeRun(w.repo, { tmp: run, copy }, (line) => said.push(line)));
    assert.strictEqual(fs.existsSync(run), false, 'the run folder is gone from its place');
    assert.strictEqual(worktrees(w).length, 1, 'the list is back to one');
    await removalOver(t, gone);
    assert.deepStrictEqual(said, [], 'nothing is said');
    assert.strictEqual(fs.existsSync(gone), true, 'the folder that will not go stays for the sweep');
    assert.strictEqual(fs.readFileSync(TINY(w), 'utf8'), 'module.exports = 5;\n', 'the live node_modules/tiny/index.js is still there');
  });

  test('removeRun of a run that will not rename and holds a link that will not unlink, under a removal that follows links: the kept line, the run folder in its place, the live node_modules/tiny/index.js whole', {
    skip: skipWithoutModes('a folder without write permission still lets its link go'),
  }, async (t) => {
    const w = liveRepo();
    const { run, copy } = filledRun(w);
    fs.mkdirSync(`${run}.gone`);
    fs.writeFileSync(path.join(`${run}.gone`, 'old.txt'), 'old\n');
    const held = path.join(copy, 'node_modules');
    fs.chmodSync(held, 0o555);
    t.after(() => fs.chmodSync(held, 0o755));
    const said = [];
    await underEnv(followingRemoval(), () => removeRun(w.repo, { tmp: run, copy }, (line) => said.push(line)));
    assert.strictEqual(said.length, 1, `one line: ${said}`);
    assert.match(said[0], new RegExp(`^could not unlink .* in the copy \\(E[A-Z]+\\); ${escapeRegex(run)} is kept$`));
    assert.strictEqual(fs.existsSync(copy), true, 'the run folder is in its place');
    assert.strictEqual(fs.readFileSync(TINY(w), 'utf8'), 'module.exports = 5;\n', 'the live node_modules/tiny/index.js is still there');
  });
});

describe('removeCopy', () => {
  test('a copy that is itself a link: the link alone goes, the folder it points at kept whole, its own link included', () => {
    const outside = mkTmp('tree-copy-outside-');
    fs.writeFileSync(path.join(outside, 'a.txt'), 'a\n');
    fs.symlinkSync(mkTmp('tree-copy-inner-'), path.join(outside, 'inner'), 'junction');
    const before = treeOf(outside);
    const copy = path.join(mkTmp('tree-copy-root-link-'), 'copy');
    fs.symlinkSync(outside, copy, 'junction');
    removeCopy(copy);
    assert.deepStrictEqual(treeOf(outside), before, 'the folder the copy pointed at is unchanged');
    assert.deepStrictEqual(fs.readdirSync(path.dirname(copy)), [], 'the link is gone');
  });

  test('a copy whose link will not unlink, under a removal that follows links: it throws naming the link, the copy and the folder it points at stay whole', {
    skip: skipWithoutModes('a folder without write permission still lets its link go'),
  }, () => {
    const outside = mkTmp('tree-copy-outside-');
    fs.writeFileSync(path.join(outside, 'a.txt'), 'a\n');
    const copy = path.join(mkTmp('tree-copy-stuck-'), 'copy');
    const held = path.join(copy, 'held');
    fs.mkdirSync(held, { recursive: true });
    fs.writeFileSync(path.join(copy, 'b.txt'), 'b\n');
    fs.symlinkSync(outside, path.join(held, 'l'), 'dir');
    const before = treeOf(copy);
    fs.chmodSync(held, 0o555);
    try {
      assert.throws(
        () => kitUnder({ ...process.env, ...followingRemoval() }, 'remove-copy.js', 'removeCopy', [[copy]]),
        { message: new RegExp(`threw: could not unlink ${escapeRegex(path.join(held, 'l'))} in the copy$`) },
        'the removal throws naming the link that would not go',
      );
    } finally {
      fs.chmodSync(held, 0o755);
    }
    assert.deepStrictEqual(treeOf(copy), before, 'the copy is still there, whole');
    assert.deepStrictEqual(treeOf(outside), { 'a.txt': 'file a\n' }, 'the folder it points at is whole');
  });

  test('a copy made of a source whose file and whose folder are locked in Finder: the copy holds both, and its removal leaves nothing', {
    skip: process.platform !== 'darwin' && 'Finder\'s lock is macOS only',
  }, async (t) => {
    const src = mkTmp('tree-copy-locked-');
    const file = path.join(src, 'sub', 'held.txt');
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, 'held\n');
    const dest = emptyDest();
    // A lock left on either would keep it past the suite's own scratch removal.
    t.after(() => spawnSync('chflags', ['-R', 'nouchg', src, dest]));
    const folder = path.join(src, 'locked');
    fs.mkdirSync(folder);
    assert.strictEqual(spawnSync('chflags', ['uchg', file, folder]).status, 0, 'the source\'s file and folder are locked');
    await copyTree(src, src, dest);
    assert.deepStrictEqual(treeOf(dest), { locked: 'dir', sub: 'dir', [path.join('sub', 'held.txt')]: 'file held\n' }, 'the locked file and folder are copied');
    removeCopy(dest);
    assert.strictEqual(fs.existsSync(dest), false, 'nothing is left of the copy');
  });
});

describe('removeSoon', () => {
  test('a folder that will not rename, <dir>.gone taken: removed on the spot, the taken one as it was', () => {
    const dir = path.join(mkTmp('tree-copy-soon-'), 'run');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
    fs.mkdirSync(`${dir}.gone`);
    fs.writeFileSync(path.join(`${dir}.gone`, 'old.txt'), 'old\n');
    removeSoon(dir);
    assert.deepStrictEqual(treeOf(path.dirname(dir)), { 'run.gone': 'dir', [path.join('run.gone', 'old.txt')]: 'file old\n' });
  });

  test('a folder holding a link to an outside folder, under a removal that follows links: gone from its place at the return, <dir>.gone soon after, the outside folder whole; a call for a folder that is missing does not throw', async (t) => {
    const outside = mkTmp('tree-copy-outside-');
    fs.writeFileSync(path.join(outside, 'a.txt'), 'a\n');
    const dir = path.join(mkTmp('tree-copy-soon-'), 'run');
    fs.mkdirSync(path.join(dir, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'sub', 'b.txt'), 'b\n');
    fs.symlinkSync(outside, path.join(dir, 'sub', 'linked'), 'junction');
    await underEnv(followingRemoval(), () => removeSoon(dir));
    assert.strictEqual(fs.existsSync(dir), false, 'nothing is at the folder\'s place at the return');
    await t.waitFor(() => assert.deepStrictEqual(fs.readdirSync(path.dirname(dir)), [], 'nothing is left beside it'), { timeout: SPAWN_TIMEOUT });
    assert.deepStrictEqual(treeOf(outside), { 'a.txt': 'file a\n' }, 'the outside folder keeps its file');
    assert.doesNotThrow(() => removeSoon(dir), 'a missing folder is no failure');
  });

  test('a folder that is itself a link: the link alone goes, soon after, and the folder it points at has nothing added or removed', async (t) => {
    const outside = mkTmp('tree-copy-outside-');
    fs.writeFileSync(path.join(outside, 'a.txt'), 'a\n');
    const dir = path.join(mkTmp('tree-copy-soon-'), 'run');
    fs.symlinkSync(outside, dir, 'junction');
    removeSoon(dir);
    await t.waitFor(() => assert.deepStrictEqual(fs.readdirSync(path.dirname(dir)), [], 'nothing is left beside it'), { timeout: SPAWN_TIMEOUT });
    assert.deepStrictEqual(treeOf(outside), { 'a.txt': 'file a\n' });
  });

  test('a process that can start no other: it ends clean, the folder out of its place, <dir>.gone kept for the sweep', () => {
    const dir = path.join(mkTmp('tree-copy-soon-'), 'run');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
    const preload = path.join(mkTmp('tree-copy-no-start-'), 'no-start.js');
    fs.writeFileSync(preload, `process.execPath = ${JSON.stringify(path.join(path.dirname(preload), 'no-node'))};\n`);
    kitUnder({ ...process.env, NODE_OPTIONS: `--require ${preload}` }, 'remove-later.js', 'removeSoon', [[dir]]);
    assert.deepStrictEqual(treeOf(path.dirname(dir)), { 'run.gone': 'dir', [path.join('run.gone', 'a.txt')]: 'file a\n' });
  });
});
