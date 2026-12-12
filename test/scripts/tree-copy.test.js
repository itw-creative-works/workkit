// Tests for workflow/lib/tree-copy.js, the Node home of a tree copy: copyTree with `only`, a
// copy equal to its source on every platform (links kept as links, modes and times kept, no
// `cp` started); fillCopy, each package's node_modules a real folder of links to the live
// repo's entries, a workspace link pointed into the copy; heldModules; worktreeAdd and
// worktreeRemove on a real scratch repo, its prune dropping a swept copy's entry, a removal under a git that deletes through links
// keeping every file the copy's links reach, one whose link will not unlink removing nothing, and one with an unreadable folder skipping git;
// removeCopy (workflow/lib/remove-copy.js) of a copy that is itself a link. The whole copy a take
// makes is test/hooks/workflow-snapshot.test.js's, through the snapshot command.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, needs,
} = require('../lib/harness');
const {
  IS_WINDOWS, homeEnv, samePath, skipWithoutFileLink, skipWithoutModes, stubToolJs, handOverJs, which, pathWith, spawnSync,
} = require('../lib/platform');
const { recordArgvJs, readArgv } = require('../lib/argv-log');
const { throughJs, followingRemoval } = require('../lib/link-follow');
const { underEnv } = require('../lib/under-env');
const { kitUnder } = require('../lib/kit-under');
const { escapeRegex } = require('../../workflow/lib/regex');
const { mkRepo } = require('../lib/git-repo');
const { treeOf, takeSnapshot } = require('../lib/red-snapshot');

// A scratch home and machine folder for this process, set before tree-copy.js loads, so
// the kit's own paths and git's ignore rules are this suite's own, never the machine's.
const HOME = mkTmp('tree-copy-home-');
Object.assign(process.env, homeEnv(HOME, { WORKKIT_USER_DIR: path.join(HOME, '.workkit') }));
delete process.env.XDG_CONFIG_HOME;

const {
  copyTree, fillCopy, fillIgnored, heldModules, worktreeAdd, worktreeRemove,
} = require('../../workflow/lib/tree-copy');
const { removeCopy } = require('../../workflow/lib/remove-copy');

/** A fresh empty folder to copy into. */
const emptyDest = () => mkTmp('tree-copy-dest-');

/** Where `p` resolves, links followed, with forward slashes. */
const real = (p) => fs.realpathSync(p).replace(/\\/g, '/');

/** Whether `p` is a real folder, no link. */
const realFolder = (p) => {
  const st = fs.lstatSync(p);
  return st.isDirectory() && !st.isSymbolicLink();
};

/** Each file under `root` by its path: its permission bits and its modified time. */
const modesAndTimes = (root) => Object.fromEntries(Object.entries(treeOf(root))
  .filter(([, kind]) => kind.startsWith('file '))
  .map(([rel]) => {
    const st = fs.lstatSync(path.join(root, rel));
    return [rel, { mode: (st.mode & 0o777).toString(8), mtime: st.mtimeMs }];
  }));

/** The paths `git worktree list` holds for the world's repo, in its order. */
const worktrees = (w) => w.git('worktree', 'list', '--porcelain').split('\n')
  .filter((line) => line.startsWith('worktree ')).map((line) => line.slice('worktree '.length));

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
    const made = spawnSync('mkfifo', [path.join(src, 'pipe')], { encoding: 'utf8' });
    assert.strictEqual(made.status, 0, `mkfifo made the FIFO: ${made.stderr}`);
    const dest = emptyDest();
    await copyTree(src, src, dest);
    // Names first: reading a copied FIFO's text would wait and never fail.
    assert.deepStrictEqual(fs.readdirSync(dest), ['kept.txt'], 'the file copied, the FIFO not');
    assert.deepStrictEqual(treeOf(dest), { 'kept.txt': 'file kept\n' }, 'the copied file holds its text');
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

describe('worktreeAdd and worktreeRemove', () => {
  test('add: a worktree of HEAD at the folder, listed; remove, forced past a change in it: the folder gone and the list back to one', async () => {
    const w = mkRepo('tree-copy-wt-', { 'src/x.js': 'module.exports = 1;\n' });
    const dest = path.join(mkTmp('tree-copy-wt-run-'), 'copy');
    worktreeAdd(w.repo, dest);
    const list = worktrees(w);
    assert.strictEqual(list.length === 2 && samePath(real(list[1]), real(dest), process.platform), true, `the list names the copy: ${list}`);
    assert.strictEqual(w.git('-C', dest, 'rev-parse', 'HEAD'), w.git('rev-parse', 'HEAD'), 'the copy is at HEAD');
    fs.writeFileSync(path.join(dest, 'stray.txt'), 'left in the copy\n');
    await worktreeRemove(w.repo, dest);
    assert.strictEqual(fs.existsSync(dest), false, 'the copy is gone');
    assert.strictEqual(worktrees(w).length, 1, 'the list is back to one');
  });

  test('remove that git does itself: the entry of a kept copy the sweep has removed since is pruned too, the list back to one', () => {
    const w = mkRepo('tree-copy-wt-', { 'src/x.js': 'module.exports = 1;\n' });
    const kept = path.join(mkTmp('tree-copy-wt-kept-'), 'copy');
    const dest = path.join(mkTmp('tree-copy-wt-run-'), 'copy');
    worktreeAdd(w.repo, kept);
    worktreeAdd(w.repo, dest);
    removeCopy(path.dirname(kept));
    assert.strictEqual(worktreeRemove(w.repo, dest), true, 'git removed the copy itself');
    assert.strictEqual(fs.existsSync(dest), false, 'the copy is gone');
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

  test('remove of a worktree git no longer recognizes: the folder removed and the list pruned', async () => {
    const w = mkRepo('tree-copy-wt-', { 'src/x.js': 'module.exports = 1;\n' });
    const dest = path.join(mkTmp('tree-copy-wt-run-'), 'copy');
    await worktreeAdd(w.repo, dest);
    fs.rmSync(path.join(dest, '.git'), { force: true });
    fs.writeFileSync(path.join(dest, 'stray.txt'), 'left in the copy\n');
    await worktreeRemove(w.repo, dest);
    assert.strictEqual(fs.existsSync(dest), false, 'the copy is gone');
    assert.strictEqual(worktrees(w).length, 1, 'the list is pruned back to one');
  });

  /**
   * A `git` for the front of a PATH that records each call into `log` and hands it to the
   * real git; on `worktree remove` it first empties every folder a link under the worktree
   * points at, as a git build that follows junctions on Windows does.
   */
  const followingGit = () => {
    const bin = mkTmp('tree-copy-follow-');
    const log = path.join(bin, 'git.log');
    stubToolJs(bin, 'git', [
      "const fs = require('fs');",
      "const path = require('path');",
      recordArgvJs(JSON.stringify(log)),
      'const args = process.argv.slice(2);',
      ...throughJs('fs.rmSync'),
      "const at = args.indexOf('-C');",
      "if (args.includes('worktree') && args.includes('remove')) through(path.resolve(at >= 0 ? args[at + 1] : process.cwd(), args[args.length - 1]));",
      handOverJs(which('git')),
    ].join('\n'));
    return { path: pathWith(bin), worktreeCalls: () => readArgv(log).filter((argv) => argv.includes('worktree')) };
  };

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

  /** A worktree copy of the world's repo, filled by fillIgnored: its folder. */
  const filledWorktree = async (w) => {
    const dest = path.join(mkTmp('tree-copy-wt-run-'), 'copy');
    await worktreeAdd(w.repo, dest);
    await fillIgnored(w.repo, dest);
    return dest;
  };

  test('remove under a git that deletes through links: the live node_modules/tiny/index.js kept, the copy gone, the list back to one', async () => {
    const w = liveRepo();
    const dest = await filledWorktree(w);
    assert.strictEqual(real(path.join(dest, 'node_modules', 'tiny')), real(path.join(w.repo, 'node_modules', 'tiny')), 'the fill linked tiny to the live repo');
    const git = followingGit();
    await underEnv({ PATH: git.path }, () => worktreeRemove(w.repo, dest));
    assert.strictEqual(fs.readFileSync(TINY(w), 'utf8'), 'module.exports = 5;\n', 'the live node_modules/tiny/index.js is still there');
    assert.strictEqual(fs.existsSync(dest), false, 'the copy is gone');
    assert.strictEqual(worktrees(w).length, 1, 'the list is back to one');
  });

  test('remove under a git that deletes through links: every file of a folder outside the repo, linked from a gitignored link the fill copied, kept', async () => {
    const w = liveRepo();
    const outside = mkTmp('tree-copy-outside-');
    fs.mkdirSync(path.join(outside, 'sub'));
    fs.writeFileSync(path.join(outside, 'a.txt'), 'a\n');
    fs.writeFileSync(path.join(outside, 'sub', 'b.txt'), 'b\n');
    fs.symlinkSync(outside, path.join(w.repo, 'linked'), 'junction');
    const dest = await filledWorktree(w);
    assert.strictEqual(real(path.join(dest, 'linked')), real(outside), 'the fill copied the link to the outside folder');
    const git = followingGit();
    await underEnv({ PATH: git.path }, () => worktreeRemove(w.repo, dest));
    assert.deepStrictEqual(treeOf(outside), {
      'a.txt': 'file a\n',
      sub: 'dir',
      [path.join('sub', 'b.txt')]: 'file b\n',
    }, 'every file in the outside folder is still there');
    assert.strictEqual(fs.existsSync(dest), false, 'the copy is gone');
  });

  test('remove of a copy whose link will not unlink, under a removal that follows links: it throws naming the link, no git worktree call runs, the copy and the live node_modules/tiny/index.js stay', {
    skip: skipWithoutModes('a folder without write permission still lets its link go'),
  }, async () => {
    const w = liveRepo();
    const dest = await filledWorktree(w);
    const held = path.join(dest, 'node_modules');
    fs.chmodSync(held, 0o555);
    const git = followingGit();
    try {
      assert.throws(
        () => kitUnder({ ...process.env, PATH: git.path, ...followingRemoval() }, 'tree-copy.js', 'worktreeRemove', [[w.repo, dest]]),
        { message: new RegExp(`threw: could not unlink ${escapeRegex(path.join(held, 'tiny'))} in the copy$`) },
        'the removal throws naming the link that would not go',
      );
    } finally {
      fs.chmodSync(held, 0o755);
    }
    assert.deepStrictEqual(git.worktreeCalls(), [], 'no git worktree call was run');
    assert.deepStrictEqual(fs.readdirSync(dest).sort(), ['.git', 'node_modules'], 'the copy is still there, whole');
    assert.strictEqual(fs.readFileSync(TINY(w), 'utf8'), 'module.exports = 5;\n', 'the live node_modules/tiny/index.js is still there');
  });

  test('remove of a copy holding a folder it cannot read, under a git that deletes through links: no throw, no git worktree remove, the prune runs, the live node_modules/tiny/index.js kept', {
    skip: skipWithoutModes('a folder without read permission still reads'),
  }, async () => {
    const w = liveRepo();
    const dest = await filledWorktree(w);
    const blocked = path.join(dest, 'blocked');
    fs.mkdirSync(blocked);
    fs.chmodSync(blocked, 0o000);
    const git = followingGit();
    try {
      await underEnv({ PATH: git.path }, () => assert.doesNotThrow(() => worktreeRemove(w.repo, dest), 'the unreadable folder ends no removal'));
    } finally {
      fs.chmodSync(blocked, 0o755);
    }
    assert.deepStrictEqual(git.worktreeCalls().map((argv) => argv.slice(-1)), [['prune']], 'the prune alone ran, no git worktree remove');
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
});
