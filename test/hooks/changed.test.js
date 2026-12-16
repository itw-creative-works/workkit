// Tests for changedSince(io, root, ms) in hooks/mods/changed.js, over a real io and a real scratch repo: the
// repo-relative paths git lists as modified or untracked (ignored files left out), plus .workkit/capture.md and
// each work folder's .workkit/state/<work>/session.md, which git ignores, each kept only when its modified time is at or after `ms`.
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

// The call's start, whole seconds so every filesystem keeps the mtimes set around it exactly.
const START = Math.floor(Date.now() / 1000) * 1000;
const BEFORE = new Date(START - 60000);
const AFTER = new Date(START + 1000);

// The ignored .workkit files a write check judges: the capture file and two work folders' session.md.
const KEPT = ['.workkit/capture.md', '.workkit/state/docs/session.md', '.workkit/state/harness/session.md'];

// A repo with a tracked file, the kit's ignore lines for .workkit, and each KEPT file, all committed
// or written before the start.
const seed = seeded((dir) => {
  const repo = path.join(dir, 'repo');
  for (const work of ['docs', 'harness']) fs.mkdirSync(path.join(repo, '.workkit', 'state', work), { recursive: true });
  fs.mkdirSync(path.join(dir, 'home'));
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
 * A fresh copy of the world: `{ repo, io, write(rel, text, at), git(...args) }`, every seeded file dated before
 * the start; `git` runs in the repo with the scratch home and answers its stdout, throwing on a non-zero exit.
 */
const mkWorld = () => {
  const dir = mkTmp('wk-changed-');
  seed(dir);
  const repo = path.join(dir, 'repo');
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
  return { repo, io: ioIn(env), write, git };
};

const changed = async (world) => [...await mods('changed').changedSince(world.io, world.repo, START)].sort();

describe('changedSince: what a call changed', () => {
  test('a tracked file rewritten and an untracked file made after the start are listed by repo-relative path', async () => {
    const world = mkWorld();
    world.write('src.js', 'module.exports = 2;\n', AFTER);
    world.write('lib/new.js', 'module.exports = 3;\n', AFTER);
    assert.deepStrictEqual(await changed(world), ['lib/new.js', 'src.js'], 'both, and nothing else');
  });

  test('a file last modified before the call began is not listed, though git shows it modified', async () => {
    const world = mkWorld();
    world.write('old.js', 'module.exports = 9;\n', BEFORE);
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
    const first = await mods('changed').changedSince(world.io, world.repo, START);
    const second = await mods('changed').changedSince(world.io, world.repo, START);
    assert.deepStrictEqual(second, first, 'the same list');
    assert.deepStrictEqual([...first].sort(), ['.workkit/capture.md', 'src.js'], 'and it is the changed files');
  });
});
