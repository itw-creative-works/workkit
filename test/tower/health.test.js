//
// Tests for tower/api/lib/health.js, per-repo health, over real git repos and a
// local bare origin: the upstream questions are exactly what a stub would beg.
//

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../lib/harness');

const { repoHealth, unreleasedCount } = require(path.join(__dirname, '..', '..', 'tower', 'api', 'lib', 'health.js'));

const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** A repo with one commit and no remote. */
const mkRepo = (root, name = 'repo') => {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'user.name', 'Test');
  fs.writeFileSync(path.join(dir, 'README.md'), '# repo\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'initial');
  return dir;
};

/** The same repo, plus a local bare origin its branch tracks. */
const mkTrackedRepo = (root) => {
  const dir = mkRepo(root, 'tracked');
  const origin = path.join(root, 'origin.git');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin], { encoding: 'utf8' });
  git(dir, 'remote', 'add', 'origin', origin);
  git(dir, 'push', '-q', '-u', 'origin', 'main');
  return dir;
};

const commit = (dir, file, body) => {
  fs.writeFileSync(path.join(dir, file), body);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', `add ${file}`);
};

const CHANGELOG = [
  '# Changelog',
  '',
  '- a preamble bullet that is not an entry',
  '',
  '## [Unreleased]',
  '',
  '### Added',
  '',
  '- [#17](../../issues/17) - The tower reads the board.',
  '- [#18](../../issues/18) - The tower reads the crew.',
  '',
  '## [1.0.0] - 2026-01-01',
  '',
  '- [#1](../../issues/1) - An older entry, already released.',
  '',
].join('\n');

describe('tower/health: git counts', () => {
  test('unpushed counts commits ahead of the upstream', async () => {
    const tmp = mkTmp('tower-health-');
    const dir = mkTrackedRepo(tmp);
    assert.strictEqual((await repoHealth(dir)).unpushed, 0, 'level with origin');
    commit(dir, 'a.txt', 'a');
    commit(dir, 'b.txt', 'b');
    assert.strictEqual((await repoHealth(dir)).unpushed, 2, 'two ahead');
    cleanup(tmp);
  });

  test('no upstream reads null, which is NOT the same as zero', async () => {
    const tmp = mkTmp('tower-health-');
    const health = await repoHealth(mkRepo(tmp));
    assert.strictEqual(health.unpushed, null, 'never pushed anywhere');
    assert.strictEqual(health.error, null, 'a local-only repo is healthy, not broken');
    cleanup(tmp);
  });

  test('an upstream that is gone reads null too', async () => {
    const tmp = mkTmp('tower-health-');
    const dir = mkTrackedRepo(tmp);
    git(dir, 'push', '-q', '-u', 'origin', 'main:gone');
    git(dir, 'push', '-q', 'origin', '--delete', 'gone');
    git(dir, 'fetch', '-q', '--prune');
    assert.strictEqual((await repoHealth(dir)).unpushed, null, 'the tracked branch was deleted');
    cleanup(tmp);
  });

  test('uncommitted counts working-tree entries', async () => {
    const tmp = mkTmp('tower-health-');
    const dir = mkRepo(tmp);
    assert.strictEqual((await repoHealth(dir)).uncommitted, 0, 'clean');
    fs.writeFileSync(path.join(dir, 'new.txt'), 'x');
    fs.writeFileSync(path.join(dir, 'README.md'), '# changed\n');
    assert.strictEqual((await repoHealth(dir)).uncommitted, 2, 'one untracked, one modified');
    cleanup(tmp);
  });

  test('lastTag is the most recent tag, or null when there is none', async () => {
    const tmp = mkTmp('tower-health-');
    const dir = mkRepo(tmp);
    assert.strictEqual((await repoHealth(dir)).lastTag, null, 'never released');
    git(dir, 'tag', 'v1.0.0');
    commit(dir, 'c.txt', 'c');
    git(dir, 'tag', 'v1.1.0');
    assert.strictEqual((await repoHealth(dir)).lastTag, 'v1.1.0', 'the latest');
    cleanup(tmp);
  });
});

describe('tower/health: the git calls', () => {
  test('one status read gives both counts, and the last tag is the one other call', async () => {
    const tmp = mkTmp('tower-health-');
    const dir = mkTrackedRepo(tmp);
    commit(dir, 'a.txt', 'a');
    fs.writeFileSync(path.join(dir, 'new.txt'), 'x');
    const calls = [];
    const exec = (cmd, args) => {
      calls.push(args.slice(2).join(' '));
      return git(dir, ...args.slice(2));
    };
    const health = await repoHealth(dir, { exec });
    assert.deepStrictEqual(calls.toSorted(), ['describe --tags --abbrev=0', 'status --porcelain=v2 --branch'], 'two git calls');
    assert.strictEqual(health.unpushed, 1, 'one ahead');
    assert.strictEqual(health.uncommitted, 1, 'one untracked');
    cleanup(tmp);
  });

  test('the two reads run side by side: the health is a promise before either answers', async () => {
    const tmp = mkTmp('tower-health-');
    const dir = mkRepo(tmp);
    git(dir, 'tag', 'v1.0.0');
    const started = [];
    const answers = [];
    const exec = (cmd, args) => new Promise((resolve) => {
      started.push(args[2]);
      answers.push(() => resolve(git(dir, ...args.slice(2))));
    });
    const pending = repoHealth(dir, { exec });
    await new Promise((resolve) => { setImmediate(resolve); });
    assert.deepStrictEqual(started.toSorted(), ['describe', 'status'], 'both asked before either answered');
    for (const answer of answers) answer();
    assert.strictEqual((await pending).lastTag, 'v1.0.0', 'the tag, read beside the status');
    cleanup(tmp);
  });
});

describe('tower/health: the CHANGELOG', () => {
  test('only bullets under [Unreleased] are counted', async () => {
    const tmp = mkTmp('tower-health-');
    const dir = mkRepo(tmp);
    fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), CHANGELOG);
    assert.strictEqual((await repoHealth(dir)).unreleasedEntries, 2, 'the preamble and the released section are excluded');
    cleanup(tmp);
  });

  test('no CHANGELOG, and an empty [Unreleased], both count zero', async () => {
    const tmp = mkTmp('tower-health-');
    const dir = mkRepo(tmp);
    assert.strictEqual((await repoHealth(dir)).unreleasedEntries, 0, 'no file');
    fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), '# Changelog\n\n## [Unreleased]\n\n## [1.0.0] - 2026-01-01\n\n- [#1](../../issues/1) - Shipped.\n');
    assert.strictEqual((await repoHealth(dir)).unreleasedEntries, 0, 'just released');
    cleanup(tmp);
  });

  test('unreleasedCount reads a file directly, and a missing one is zero', () => {
    const tmp = mkTmp('tower-health-');
    const file = path.join(tmp, 'CHANGELOG.md');
    fs.writeFileSync(file, CHANGELOG);
    assert.strictEqual(unreleasedCount(file), 2, 'two entries');
    assert.strictEqual(unreleasedCount(path.join(tmp, 'absent.md')), 0, 'no file');
    cleanup(tmp);
  });
});

describe('tower/health: nothing throws', () => {
  test('a path that is not a git repository reports an error and nulls', async () => {
    const tmp = mkTmp('tower-health-');
    const folder = path.join(tmp, 'plain');
    fs.mkdirSync(folder);
    for (const dir of [path.join(tmp, 'not-a-repo'), folder]) {
      const health = await repoHealth(dir);
      assert.strictEqual(health.error, `not a git repository: ${dir}`, 'the error names the problem');
      assert.strictEqual(health.unpushed, null, 'null');
      assert.strictEqual(health.uncommitted, null, 'null');
      assert.strictEqual(health.lastTag, null, 'null');
      assert.strictEqual(health.unreleasedEntries, 0, 'zero');
    }
    cleanup(tmp);
  });

  test("a git read that fails in a repo names the command and git's own words", async () => {
    const tmp = mkTmp('tower-health-');
    const dir = mkRepo(tmp);
    fs.writeFileSync(path.join(dir, '.git', 'index'), 'not an index');
    const health = await repoHealth(dir);
    assert.ok(health.error.startsWith(`Command failed: git -C ${dir} status --porcelain=v2 --branch\n`), `the command, got: ${health.error}`);
    assert.match(health.error, /index/, 'and what git said is wrong');
    cleanup(tmp);
  });

  test('every field is present on every path, so a tile always renders', async () => {
    const tmp = mkTmp('tower-health-');
    const expected = ['error', 'lastTag', 'uncommitted', 'unpushed', 'unreleasedEntries'];
    assert.deepStrictEqual(Object.keys(await repoHealth(mkRepo(tmp))).toSorted(), expected, 'healthy repo');
    assert.deepStrictEqual(Object.keys(await repoHealth(path.join(tmp, 'nope'))).toSorted(), expected, 'broken path');
    cleanup(tmp);
  });
});
