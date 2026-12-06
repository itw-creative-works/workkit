// Tests for safety:release-taken's logic: the workspace packages a release commit asks about.
// The shared prologue (the verdict call, the texts) is ./helpers.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { TAKEN, judgeRelease } = require('./helpers');

describe('release-taken: workspaces', () => {
  test('a packages/* package that is taken bounces, and a private package is not asked', async () => {
    const { deny, calls } = await judgeRelease('chore(release): 2.0.0', {
      pkg: { name: 'family', version: '2.0.0', private: true, workspaces: ['packages/*'] },
      packages: {
        'packages/core': { name: '@fam/core', version: '2.0.0', private: false, files: ['dist'] },
        'packages/secret': { name: '@fam/secret', version: '2.0.0', private: true, files: ['dist'] },
      },
      npmTaken: ['@fam/core@2.0.0'],
    });
    assert.strictEqual(deny, TAKEN('this release commit', 'npm already has @fam/core@2.0.0'), 'one taken package is a taken family release');
    assert.deepStrictEqual(calls.npm, ['@fam/core@2.0.0'], 'only the publishable package is asked');
  });

  test('a pattern the plan does not expand, pkgs/*/x/*: the verdict says so, and no package under pkgs is asked', async () => {
    const { text, calls } = await judgeRelease('chore(release): 2.0.0', {
      pkg: { name: 'family', version: '2.0.0', private: true, workspaces: ['pkgs/*/x/*'] },
      packages: {
        'pkgs/a/x/core': { name: '@fam/core', version: '2.0.0', private: false, files: ['dist'] },
      },
      npmTaken: ['@fam/core@2.0.0'],
    });
    const line = 'release-taken: the workspace pattern pkgs/*/x/* was not expanded, so its packages were not checked.';
    assert.strictEqual(text.split('\n').includes(line), true, `says "${line}", got: ${text}`);
    assert.strictEqual(calls.npm.some((spec) => spec.startsWith('@fam/core@')), false, `the package is never asked, got: ${calls.npm.join(' ')}`);
  });
});
