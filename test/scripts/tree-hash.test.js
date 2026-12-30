// Tests for workflow/lib/tree-hash.js run as a command, the one home of a tree
// id: the working tree's, a package's own in a workspaces repo, and the
// index's under -i; for its `diskChange`, what the disk holds unlike HEAD; and
// for its `codeId`, an id read from a tree taken before.
// The expected ids come from the tests' own treeHash (test/lib/suite-record.js)
// or from git itself, never from the kit.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run, SPAWN_TIMEOUT,
} = require('../lib/harness');
const { mkRepo } = require('../lib/git-repo');
const { treeHash } = require('../lib/suite-record');

const TREE_HASH = path.join(__dirname, '..', '..', 'workflow', 'lib', 'tree-hash.js');
const {
  codeId, diskChange, diskTree, treeId,
} = require(TREE_HASH);
const ID = /^[0-9a-f]{40,64}$/;

// `node tree-hash.js <args>` in the world's env, from <cwd> (the repo by default).
const hashCmd = (w, args, { cwd = w.repo, env = {} } = {}) => run(process.execPath, [TREE_HASH, ...args], { cwd, env: { ...w.env, ...env } });

// The id the command printed, failing the case when it printed none.
const idOf = (w, args, opts) => {
  const res = hashCmd(w, args, opts);
  const id = res.stdout.trim();
  assert.strictEqual(res.status, 0, `tree-hash.js ${args.slice(1).join(' ')} printed a tree id, got: ${res.status} ${res.stdout}|${res.stderr}`);
  assert.match(id, ID, `tree-hash.js ${args.slice(1).join(' ')} printed a tree id, got: ${res.status} ${res.stdout}|${res.stderr}`);
  return id;
};

// git in the world's repo under <env>, its stdout trimmed.
const gitIn = (w, args, env = {}) => run('git', args, { cwd: w.repo, env: { ...w.env, ...env } }).stdout.trim();

// The tree of the index file <index> less .workkit, taken by git on a scratch copy.
const indexTree = (w, index) => {
  const copy = path.join(mkTmp('tree-hash-index-'), 'index');
  fs.copyFileSync(index, copy);
  gitIn(w, ['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', '.workkit'], { GIT_INDEX_FILE: copy });
  return gitIn(w, ['write-tree'], { GIT_INDEX_FILE: copy });
};

// A committed workspaces repo: packages a, its nested package a/sub, b, and c depending on a.
const workspacesRepo = (workspaces = ['packages/*', 'packages/a/sub']) => mkRepo('tree-hash-ws-', {
  'package.json': JSON.stringify({ name: 'fixture', private: true, workspaces }),
  'packages/a/package.json': JSON.stringify({ name: 'a', version: '1.0.0' }),
  'packages/a/index.js': 'module.exports = 1;\n',
  'packages/a/sub/package.json': JSON.stringify({ name: 'sub', version: '1.0.0' }),
  'packages/a/sub/index.js': 'module.exports = 2;\n',
  'packages/b/package.json': JSON.stringify({ name: 'b', version: '1.0.0' }),
  'packages/b/index.js': 'module.exports = 3;\n',
  'packages/c/package.json': JSON.stringify({ name: 'c', version: '1.0.0', dependencies: { a: '1.0.0' } }),
  'packages/c/index.js': 'module.exports = 4;\n',
});

describe('tree-hash.js: the working tree', () => {
  test('the id is the tests\' own treeHash: an untracked file changes it, an ignored file and one under .workkit/ do not, the real index untouched', () => {
    const w = mkRepo('tree-hash-work-', { '.gitignore': 'ignored.txt\n', 'app.js': 'one\n' });
    w.write('app.js', 'two\n');
    const edited = idOf(w, [w.repo]);
    assert.strictEqual(edited, treeHash(w.repo), 'the id the tests\' treeHash gives');
    w.write('ignored.txt', 'x\n');
    w.write('.workkit/suite.log', 'script-shell: exit 0\n');
    assert.strictEqual(idOf(w, [w.repo]), edited, 'an ignored file and a file under .workkit/ leave the id');
    w.write('new.js', 'x\n');
    const untracked = idOf(w, [w.repo]);
    assert.notStrictEqual(untracked, edited, 'an untracked file changes the id');
    assert.strictEqual(untracked, treeHash(w.repo), 'and the id is still the tests\' treeHash');
    assert.strictEqual(gitIn(w, ['diff', '--cached', '--name-only']), '', 'the real index is never touched');
  });

  test('a file edited to the same size within the index\'s own second: the id changes', async (t) => {
    const w = mkRepo('tree-hash-racy-', { 'seed.txt': 'x\n' });
    w.write('a.js', 'one\n');
    gitIn(w, ['add', '-A']);
    const added = Math.floor(Date.now() / 1000);
    w.write('a.js', 'two\n');
    // Past the index's second, so a copy stamped now would trust the stale stat.
    await t.waitFor(() => assert.ok(Math.floor(Date.now() / 1000) > added, 'the clock passed the index\'s second'), { timeout: SPAWN_TIMEOUT });
    const now = idOf(w, [w.repo]);
    assert.strictEqual(now, treeHash(w.repo), 'the edited content, the tests\' treeHash of the edit');
    assert.notStrictEqual(now, gitIn(w, ['write-tree']), 'never the tree the index\'s stale stat holds');
  });
});

describe('tree-hash.js: -i, the index', () => {
  test('the id is the real index\'s tree less .workkit: a staged edit in, an unstaged one out', () => {
    const w = mkRepo('tree-hash-index-', { 'app.js': 'one\n' });
    w.write('app.js', 'staged\n');
    w.write('.workkit/settings.json', '{ "enabled": true, "x": 1 }\n');
    gitIn(w, ['add', '-A']);
    w.write('app.js', 'unstaged\n');
    const want = indexTree(w, path.join(w.repo, '.git', 'index'));
    assert.strictEqual(idOf(w, [w.repo, '-i']), want, 'the index\'s tree less .workkit');
    assert.strictEqual(gitIn(w, ['diff', '--cached', '--name-only']), '.workkit/settings.json\napp.js', 'and the real index still holds its staged files');
  });

  test('GIT_INDEX_FILE is honoured, absolute or relative to the root, from any folder', () => {
    const w = mkRepo('tree-hash-alt-', { 'app.js': 'one\n' });
    const alt = path.join(w.repo, '.git', 'alt-index');
    fs.copyFileSync(path.join(w.repo, '.git', 'index'), alt);
    w.write('extra.js', 'x\n');
    gitIn(w, ['add', 'extra.js'], { GIT_INDEX_FILE: alt });
    const want = indexTree(w, alt);
    assert.notStrictEqual(want, indexTree(w, path.join(w.repo, '.git', 'index')), 'the other index holds another tree');
    const elsewhere = mkTmp('tree-hash-cwd-');
    assert.strictEqual(idOf(w, [w.repo, '-i'], { cwd: elsewhere, env: { GIT_INDEX_FILE: alt } }), want, 'an absolute GIT_INDEX_FILE');
    assert.strictEqual(idOf(w, [w.repo, '-i'], { cwd: elsewhere, env: { GIT_INDEX_FILE: '.git/alt-index' } }), want, 'a GIT_INDEX_FILE relative to the root');
  });
});

describe('tree-hash.js: a package\'s own id', () => {
  test('workspace packages the package neither holds, sits in, nor depends on are left out', () => {
    const w = workspacesRepo();
    assert.strictEqual(idOf(w, [w.repo, 'packages/a']), treeHash(w.repo, ['packages/b', 'packages/c']), 'a holds sub, so b and c go');
    assert.strictEqual(idOf(w, [w.repo, 'packages/a/sub']), treeHash(w.repo, ['packages/b', 'packages/c']), 'sub sits in a, so b and c go');
    assert.strictEqual(idOf(w, [w.repo, 'packages/c']), treeHash(w.repo, ['packages/b', 'packages/a/sub']), 'c depends on a, so b and sub go');
    assert.strictEqual(idOf(w, [w.repo, '.']), treeHash(w.repo), '`.` is the whole tree');
  });

  test('a workspace read that fails: its workspaces: line on stderr, the whole tree\'s id, exit 0', () => {
    const w = workspacesRepo(['packages/**']);
    const res = hashCmd(w, [w.repo, 'packages/a']);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    assert.strictEqual(res.stdout.trim(), treeHash(w.repo), 'the whole tree\'s id');
    const said = res.stderr.split('\n').filter(Boolean);
    assert.ok(said.length === 1 && said[0].startsWith('workspaces: '), `one workspaces: line, got: ${res.stderr}`);
  });
});

describe('tree-hash.js: codeId, the id of a tree taken before', () => {
  test('case 54: of the root and of each package it is the id treeId gives, with files under .workkit both tracked and not; an edit after the tree was taken moves none of them', () => {
    const w = mkRepo('tree-hash-code-', {
      'package.json': JSON.stringify({ name: 'fixture', private: true, workspaces: ['packages/*'] }),
      'packages/a/package.json': JSON.stringify({ name: 'a', version: '1.0.0' }),
      'packages/a/index.js': 'module.exports = 1;\n',
      'packages/b/package.json': JSON.stringify({ name: 'b', version: '1.0.0' }),
      'packages/b/index.js': 'module.exports = 2;\n',
      '.workkit/agents/worker.md': 'as committed\n',
    });
    w.write('.workkit/agents/worker.md', 'edited\n');
    w.write('.workkit/state/notes.md', 'in no commit\n');
    w.write('packages/a/index.js', 'module.exports = 3;\n');
    w.write('packages/b/new.js', '');
    const PKGS = ['', 'packages/a', 'packages/b'];
    const want = [treeHash(w.repo), treeHash(w.repo, ['packages/b']), treeHash(w.repo, ['packages/a'])];
    assert.deepStrictEqual(PKGS.map((pkg) => treeId(w.repo, pkg)), want, 'the ids of the disk');
    const code = diskTree(w.repo);
    const ids = () => PKGS.map((pkg) => codeId(w.repo, pkg, code));
    assert.deepStrictEqual(ids(), want, 'the same ones, read from the tree');
    // On the disk each package now depends on the other, so an id read there would leave neither out.
    for (const [name, other] of [['a', 'b'], ['b', 'a']]) {
      w.write(`packages/${name}/package.json`, JSON.stringify({ name, version: '1.0.0', dependencies: { [other]: '1.0.0' } }));
    }
    assert.deepStrictEqual(ids(), want, 'and still so once the disk holds other code');
  });
});

describe('tree-hash.js: diskChange, what the disk holds unlike HEAD', () => {
  test('case 12: the edited, deleted and untracked paths, never an ignored one, each and an unchanged one asked for with its mode and blob, a deleted one with none; the real index is not written', () => {
    const w = mkRepo('tree-hash-disk-', {
      '.gitignore': 'ignored.txt\n', 'edited.js': 'one\n', 'gone.js': 'moved\n', 'same.js': 'same\n',
    });
    w.write('edited.js', 'two\n');
    w.write('.workkit/settings.json', '{ "enabled": true, "x": 1 }\n');
    // The deleted file's own bytes, so git could call the two a rename.
    fs.rmSync(path.join(w.repo, 'gone.js'));
    w.write('new.js', 'moved\n');
    // First in name order, where a list read trimmed loses the space.
    w.write(' led.js', 'led\n');
    w.write('ignored.txt', 'x\n');
    const index = path.join(w.repo, '.git', 'index');
    const before = fs.readFileSync(index);
    const { changed, entries } = diskChange(w.repo, ['same.js']);
    assert.deepStrictEqual([...changed].sort(), [' led.js', '.workkit/settings.json', 'edited.js', 'gone.js', 'new.js'], 'every path unlike HEAD');
    const entryOf = (rel) => `100644 ${w.git('hash-object', rel).trim()}`;
    assert.deepStrictEqual({ ...entries }, {
      ...Object.fromEntries([' led.js', '.workkit/settings.json', 'edited.js', 'new.js', 'same.js'].map((rel) => [rel, entryOf(rel)])),
      'gone.js': '',
    }, 'each of them and the unchanged one, as git would commit it');
    assert.deepStrictEqual(fs.readFileSync(index), before, 'the real index, byte for byte');
  });

  test('case 12: a submodule moved to another commit is a change, where git is told to ignore submodules too', () => {
    const w = mkRepo('tree-hash-sub-', { 'a.js': 'one\n' });
    const inSub = (...args) => {
      const res = run('git', args, { cwd: path.join(w.repo, 'sub'), env: w.env });
      assert.strictEqual(res.status, 0, `git ${args.join(' ')}: ${res.output}`);
    };
    fs.mkdirSync(path.join(w.repo, 'sub'));
    inSub('init', '-q');
    inSub('config', 'user.email', 'test@example.com');
    inSub('config', 'user.name', 'Test');
    inSub('commit', '-q', '--allow-empty', '-m', 'one');
    w.git('add', 'sub');
    w.git('commit', '-q', '-m', 'chore: add the submodule');
    w.git('config', 'diff.ignoreSubmodules', 'all');
    assert.deepStrictEqual(diskChange(w.repo).changed, [], 'nothing moved yet');
    inSub('commit', '-q', '--allow-empty', '-m', 'two');
    assert.deepStrictEqual(diskChange(w.repo).changed, ['sub'], 'the moved submodule');
  });
});

describe('tree-hash.js: the forms it refuses', () => {
  test('-i beside another flag or a package: one line, exit 1, no id', () => {
    const w = mkRepo('tree-hash-refuse-', { 'app.js': 'one\n' });
    for (const args of [['-i', 'extra'], ['.', '-i'], ['packages/a', '-i'], ['-i', '--index', path.join(w.tmp, 'index')]]) {
      const res = hashCmd(w, [w.repo, ...args]);
      assert.strictEqual(res.status, 1, `${args.join(' ')}: exit 1`);
      assert.strictEqual(res.stdout, '', `${args.join(' ')}: nothing on stdout`);
      assert.strictEqual(res.stderr, 'tree-hash: -i takes no other flag or package\n', `${args.join(' ')}: the one line`);
    }
  });

  test('no root: one line, exit 1, no id', () => {
    const w = mkRepo('tree-hash-noroot-', { 'app.js': 'one\n' });
    const res = hashCmd(w, []);
    assert.strictEqual(res.status, 1, 'exit 1');
    assert.strictEqual(res.stdout, '', 'nothing on stdout');
    assert.strictEqual(res.stderr, 'tree-hash: a repo root is required\n', 'the one line');
  });
});
