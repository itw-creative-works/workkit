// Tests for hooks/mods/changed.js over a real io and a real scratch repo. changedSince(io, root, ms): the
// repo-relative paths git lists as modified or untracked (ignored files left out), plus .workkit/capture.md and
// each work folder's .workkit/state/<work>/session.md, which git ignores, each kept only when it was modified at or after
// `ms`, or moved in then with an older modified time. workkitTopSince: the same rule for the top of .workkit/.
// The disk check that runs the write checks on that list: test/hooks/script-write.test.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, seeded,
} = require('../lib/harness');
const { homeEnv, spawnSync } = require('../lib/platform');
const { mods } = require('../lib/mods-inputs');
const { ioIn } = require('../../workflow/lib/io');
const { OPT_IN_SHAPES } = require('../lib/git-repo');

// A modified time on each side of every case's start.
const BEFORE = new Date(Date.now() - 60000);
const AFTER = new Date(Date.now() + 3600000);

// The ignored .workkit files a write check judges: the capture file and two work folders' session.md.
const KEPT = ['.workkit/capture.md', '.workkit/state/docs/session.md', '.workkit/state/harness/session.md'];

// A repo with a tracked file, the kit's ignore lines for .workkit, and each KEPT file, all committed
// or written before the start; beside it, a file and a folder of files a case moves in.
const seed = seeded((dir) => {
  const repo = path.join(dir, 'repo');
  for (const work of ['docs', 'harness']) fs.mkdirSync(path.join(repo, '.workkit', 'state', work), { recursive: true });
  fs.mkdirSync(path.join(dir, 'home'));
  fs.mkdirSync(path.join(dir, 'outside', 'pkg', 'deep'), { recursive: true });
  for (const rel of ['moved.js', 'pkg/a.js', 'pkg/deep/b.js']) fs.writeFileSync(path.join(dir, 'outside', rel), 'module.exports = 0;\n');
  fs.writeFileSync(path.join(repo, 'src.js'), 'module.exports = 1;\n');
  fs.writeFileSync(path.join(repo, 'old.js'), 'module.exports = 1;\n');
  fs.writeFileSync(path.join(repo, '.gitignore'), '.workkit/*\n!.workkit/settings.json\nbuild/\n');
  fs.writeFileSync(path.join(repo, '.workkit', 'settings.json'), OPT_IN_SHAPES.current);
  const env = homeEnv(path.join(dir, 'home'), { PATH: process.env.PATH });
  for (const args of [['init', '-q', '-b', 'main'], ['config', 'user.email', 'test@example.com'], ['config', 'user.name', 'Test'],
    ['add', '-A'], ['commit', '-q', '-m', 'init']]) {
    const res = spawnSync('git', args, { cwd: repo, env, encoding: 'utf8' });
    if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
  }
  for (const rel of KEPT) fs.writeFileSync(path.join(repo, rel), '# notes\n');
});

/**
 * A call's start later than the change time (ctime) of every file so far, which no test can set: the next whole
 * millisecond past a new file's own, once the filesystem's clock, which may trail, has reached it.
 */
const startAfter = (dir) => {
  const probe = path.join(dir, 'probe');
  const changeTime = () => {
    fs.writeFileSync(probe, 'x');
    return fs.statSync(probe).ctimeMs;
  };
  const start = Math.floor(changeTime()) + 1;
  let at = 0;
  while (at < start) at = changeTime();
  return start;
};

/**
 * A fresh copy of the world: `{ repo, io, start, write(rel, text, at), moveIn(name, rel), git(...args) }`, every
 * file in it older than `start`, `earlier` (path to text) the uncommitted ones another writer left; `moveIn` renames
 * a file or folder beside the repo into it, as `mv` does; `git` answers its stdout, throwing on a non-zero exit.
 */
const mkWorld = (earlier = {}) => {
  const dir = mkTmp('wk-changed-');
  seed(dir);
  const repo = path.join(dir, 'repo');
  const outside = path.join(dir, 'outside');
  const env = homeEnv(path.join(dir, 'home'), { PATH: process.env.PATH });
  const git = (...args) => {
    const res = spawnSync('git', args, { cwd: repo, env, encoding: 'utf8' });
    if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
    return res.stdout;
  };
  const write = (rel, text, at) => {
    const file = path.join(repo, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (text !== null) fs.writeFileSync(file, text);
    fs.utimesSync(file, at, at);
  };
  for (const rel of ['src.js', 'old.js', '.gitignore', '.workkit/settings.json', ...KEPT]) {
    write(rel, null, BEFORE);
  }
  for (const [rel, text] of Object.entries(earlier)) write(rel, text, BEFORE);
  for (const rel of ['moved.js', 'pkg/a.js', 'pkg/deep/b.js', 'pkg/deep', 'pkg']) fs.utimesSync(path.join(outside, rel), BEFORE, BEFORE);
  const moveIn = (name, rel) => {
    fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
    fs.renameSync(path.join(outside, name), path.join(repo, rel));
  };
  return {
    repo, io: ioIn(env), start: startAfter(dir), write, moveIn, git,
  };
};

const changed = async (world, io = world.io) => [...await mods('changed').changedSince(io, world.repo, world.start)].sort();

describe('changedSince: what a call changed', () => {
  test('a tracked file rewritten and an untracked file made after the start are listed by repo-relative path', async () => {
    const world = mkWorld();
    world.write('src.js', 'module.exports = 2;\n', AFTER);
    world.write('lib/new.js', 'module.exports = 3;\n', AFTER);
    assert.deepStrictEqual(await changed(world), ['lib/new.js', 'src.js'], 'both, and nothing else');
  });

  test('a file last modified before the call began is not listed, though git shows it modified', async () => {
    const world = mkWorld({ 'old.js': 'module.exports = 9;\n' });
    world.write('src.js', 'module.exports = 2;\n', AFTER);
    const status = world.git('status', '--porcelain');
    assert.strictEqual(status.includes('old.js'), true, `git shows old.js modified, got: ${status}`);
    assert.deepStrictEqual(await changed(world), ['src.js'], 'old.js left out');
  });

  test('a file written and staged after the start is listed, a new one and a tracked one alike', async () => {
    const world = mkWorld();
    world.write('src.js', 'module.exports = 2;\n', AFTER);
    world.write('lib/staged.js', 'module.exports = 4;\n', AFTER);
    world.git('add', 'src.js', 'lib/staged.js');
    assert.deepStrictEqual(await changed(world), ['lib/staged.js', 'src.js'], 'both staged files');
  });

  test('the capture file and each work folder\'s session.md, which git ignores, are listed when changed after the start, another ignored file never', async () => {
    const world = mkWorld();
    for (const rel of KEPT) world.write(rel, '# notes\n\n- a thought\n', AFTER);
    world.write('build/out.js', 'x\n', AFTER);
    assert.deepStrictEqual(await changed(world), KEPT, 'the three, the build output left out');
  });

  test('a call that changes no file lists nothing, the .workkit files included', async () => {
    assert.deepStrictEqual(await changed(mkWorld()), [], 'nothing');
  });

  test('changedSince called twice with the same root and time answers the same list both times', async () => {
    const world = mkWorld();
    world.write('src.js', 'module.exports = 2;\n', AFTER);
    world.write('.workkit/capture.md', '# capture\n\n- a thought\n', AFTER);
    const first = await changed(world);
    const second = await changed(world);
    assert.deepStrictEqual(second, first, 'the same list');
    assert.deepStrictEqual(first, ['.workkit/capture.md', 'src.js'], 'and it is the changed files');
  });
});

describe('changedSince: a file moved in with an old modified time', () => {
  test('a file moved into a folder is listed, an older uncommitted file beside it is not', async () => {
    const world = mkWorld({ 'lib/beside.js': 'module.exports = 5;\n' });
    world.moveIn('moved.js', 'lib/moved.js');
    assert.deepStrictEqual(await changed(world), ['lib/moved.js'], 'the moved file alone');
  });

  test('a folder moved in: each file under it is listed, the older uncommitted files around it are not', async () => {
    const world = mkWorld({ 'old.js': 'module.exports = 9;\n', 'lib/beside.js': 'module.exports = 5;\n' });
    world.moveIn('pkg', 'pkg');
    assert.deepStrictEqual(await changed(world), ['pkg/a.js', 'pkg/deep/b.js'], 'the moved folder\'s files alone');
  });

  test('a link is read by its own change time: an older one whose target was just written is not listed', async () => {
    const world = mkWorld();
    const link = path.join(world.repo, 'lib/link.js');
    fs.mkdirSync(path.dirname(link), { recursive: true });
    fs.symlinkSync(path.join(world.repo, '..', 'outside', 'pkg', 'a.js'), link, 'file');
    fs.lutimesSync(link, BEFORE, BEFORE);
    const start = startAfter(path.dirname(world.repo));
    world.moveIn('moved.js', 'lib/moved.js');
    fs.appendFileSync(link, '// more\n');
    assert.deepStrictEqual([...await mods('changed').changedSince(world.io, world.repo, start)].sort(), ['lib/moved.js'], 'the moved file alone');
  });

  test('a call that rewrites a file in place starts git alone, though older uncommitted files stand beside it', async () => {
    const world = mkWorld({ 'old.js': 'module.exports = 9;\n' });
    world.write('src.js', 'module.exports = 2;\n', AFTER);
    const programs = [];
    await changed(world, { ...world.io, run: (argv, init) => { programs.push(argv[0]); return world.io.run(argv, init); } });
    assert.deepStrictEqual(programs, ['git', 'git'], 'the two listings, and no read of the change times');
  });
});

describe('workkitTopSince: the top of .workkit/', () => {
  test('a file moved in with an old modified time is listed, an older one beside it is not', async () => {
    const world = mkWorld({ '.workkit/earlier.txt': 'x\n' });
    world.moveIn('moved.js', '.workkit/moved.js');
    assert.deepStrictEqual(await mods('changed').workkitTopSince(world.io, world.repo, world.start), ['moved.js'], 'the moved file alone');
  });
});
