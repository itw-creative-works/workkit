// Tests for workflow/changelog/changelog-links.js, the release-time CHANGELOG backfill:
// reading the origin remote into the GitHub slug its links are built from.
// The shared prologue is ./helpers.js.

const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../../lib/harness');
const {
  repoSlug, cleanup, git,
} = require('./helpers');

describe('changelog-links: reading the remote', () => {
  test('parses both GitHub remote URL forms, and rejects others', () => {
    const dir = mkTmp('cll-');
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'remote', 'add', 'origin', 'git@github.com:alice/.dotfiles.git');
    assert.strictEqual(repoSlug(dir), 'alice/.dotfiles', 'ssh form');
    git(dir, 'remote', 'set-url', 'origin', 'https://github.com/alice/.dotfiles.git');
    assert.strictEqual(repoSlug(dir), 'alice/.dotfiles', 'https form');
    git(dir, 'remote', 'set-url', 'origin', 'https://gitlab.com/alice/x.git');
    assert.strictEqual(repoSlug(dir), null, 'a non-GitHub remote has nothing to link to');
    git(dir, 'remote', 'set-url', 'origin', 'https://github.com/alice/.dotfiles/');
    assert.strictEqual(repoSlug(dir), 'alice/.dotfiles', 'a trailing slash is tolerated');
    git(dir, 'remote', 'remove', 'origin');
    assert.strictEqual(repoSlug(dir), null, 'no origin remote resolves to no slug');
    cleanup(dir);
  });

  test('the slug comes from the engine rule, behind a GitHub-only gate', () => {
    // repoSlug reads `slugFromRemote` (workflow/slug.js), so every trailing
    // separator comes off, not one. The links are GitHub's, so a remote
    // anywhere else has nothing to link to.
    const dir = mkTmp('cll-');
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'remote', 'add', 'origin', 'https://github.com/alice/.dotfiles//');
    assert.strictEqual(repoSlug(dir), 'alice/.dotfiles', 'every trailing slash, not one');
    git(dir, 'remote', 'set-url', 'origin', 'https://github.com/alice/.dotfiles/');
    assert.strictEqual(repoSlug(dir), 'alice/.dotfiles', 'and one is still tolerated');
    git(dir, 'remote', 'set-url', 'origin', 'C:\\Users\\x\\theirs.git');
    assert.strictEqual(repoSlug(dir), null, 'a local path names a repo, but not one on GitHub');
    git(dir, 'remote', 'set-url', 'origin', 'https://gitlab.com/alice/x.git');
    assert.strictEqual(repoSlug(dir), null, 'and neither does another host');
    cleanup(dir);
  });
});
