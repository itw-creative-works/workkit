// Tests for workflow/lib/git.js: `repoRoot(cwd, globals)`, `headSha(cwd)` and `gitIn(root, args, options)`, the git
// reads the kit's JavaScript scripts share, and `dropRepoVars(env)`, which clears an env of the variables naming one
// repo. Every read's case asks a real git about a real folder in scratch; the expected answer is read from the folder
// itself (its real path, its branch's ref file), never git's answer read back.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../lib/harness');
const { gitPath } = require('../lib/platform');
const { mkRepo, mkOriginRepo, FIXTURE_ORIGIN } = require('../lib/git-repo');
const {
  repoRoot, headSha, gitIn, dropRepoVars,
} = require('../../workflow/lib/git');

describe('lib/git.js: repoRoot', () => {
  test('inside a repo, from its root or a subfolder, it answers the top level, trimmed', () => {
    const repo = mkOriginRepo(mkTmp('lib-git-repo-'), FIXTURE_ORIGIN);
    const sub = path.join(repo, 'a', 'b');
    fs.mkdirSync(sub, { recursive: true });
    const top = gitPath(fs.realpathSync.native(repo));
    assert.strictEqual(repoRoot(repo), top, 'from the root, the top level with no trailing newline');
    assert.strictEqual(repoRoot(sub), top, 'and from a subfolder two levels down, the same top level');
  });

  test('a folder outside any repo answers null', () => {
    assert.strictEqual(repoRoot(mkTmp('lib-git-plain-')), null, 'a plain scratch folder is in no repo');
  });

  test('a folder that does not exist answers null', () => {
    assert.strictEqual(repoRoot(path.join(mkTmp('lib-git-gone-'), 'missing')), null, 'a missing path is in no repo');
  });

  test('from a folder outside any repo, git\'s leading -C <repo> answers that repo\'s top level; with no options, null as before', () => {
    const repo = mkOriginRepo(mkTmp('lib-git-c-repo-'), FIXTURE_ORIGIN);
    const outside = mkTmp('lib-git-c-plain-');
    assert.strictEqual(repoRoot(outside, ['-C', repo]), gitPath(fs.realpathSync.native(repo)), 'the repo -C names');
    assert.strictEqual(repoRoot(outside), null, 'the folder itself is in no repo');
  });
});

describe('lib/git.js: headSha', () => {
  test('in a committed repo, from a subfolder, it answers the branch tip, trimmed', () => {
    const g = mkRepo('lib-git-head-', { 'a/b/.keep': '' });
    const tip = fs.readFileSync(path.join(g.repo, '.git', 'refs', 'heads', 'main'), 'utf8').trim();
    assert.strictEqual(headSha(path.join(g.repo, 'a', 'b')), tip, 'the full sha the main ref file holds');
  });

  test('a repo with no commit, or a folder outside any repo, answers null', () => {
    assert.strictEqual(headSha(mkOriginRepo(mkTmp('lib-git-empty-'), FIXTURE_ORIGIN)), null, 'an unborn HEAD has no sha');
    assert.strictEqual(headSha(mkTmp('lib-git-plain-')), null, 'a plain scratch folder is in no repo');
  });
});

describe('lib/git.js: gitIn', () => {
  test('a read printing more than a megabyte answers status 0 with every byte', () => {
    const big = 'x'.repeat(2 * 1024 * 1024);
    const w = mkRepo('lib-git-big-', { 'big.txt': big });
    const blob = w.git('rev-parse', 'HEAD:big.txt').trim();
    const res = gitIn(w.repo, ['cat-file', 'blob', blob], { encoding: 'utf8' });
    assert.strictEqual(res.status, 0, `cat-file exits 0: ${res.error || res.stderr}`);
    assert.strictEqual(res.stdout.length, big.length, 'every byte of the 2 MiB blob');
    assert.strictEqual(res.stdout, big, 'the blob as written');
  });
});

describe('lib/git.js: dropRepoVars', () => {
  test('case 13: the variables naming one repo go; a machine\'s settings, the author and PATH stay', () => {
    const stay = { GIT_CONFIG_COUNT: '0', GIT_CONFIG_PARAMETERS: "'user.name=Test'", GIT_AUTHOR_NAME: 'Test', PATH: process.env.PATH };
    const env = {
      GIT_DIR: '/r/.git', GIT_WORK_TREE: '/r', GIT_INDEX_FILE: '/r/.git/index', GIT_PREFIX: 'sub/', GIT_COMMON_DIR: '/r/.git', GIT_CONFIG: '/r/.git/config', ...stay,
    };
    dropRepoVars(env);
    assert.deepStrictEqual(env, stay, 'what is left');
  });
});
