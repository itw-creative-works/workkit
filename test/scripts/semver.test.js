// Tests for workflow/ship/semver.js: the one version comparison the kit carries.
// The morning brief's upstream news walks Claude Code's releases with it and
// the ship's publish plan checks each version's shape, so both readings are
// the question here: semver order, and a dotted number with fewer parts.

const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test,
} = require('../lib/harness');

const { compareVersions, isSemver } = require(path.join(__dirname, '..', '..', 'workflow', 'ship', 'semver.js'));

describe('semver: compareVersions', () => {
  test('numbers compare numerically, and a prerelease sorts below its release', () => {
    assert.strictEqual(compareVersions('1.10.0', '1.9.0'), 1, 'ten is past nine');
    assert.strictEqual(compareVersions('1.0.0', '1.0.0'), 0, 'equal');
    assert.strictEqual(compareVersions('0.9.9', '1.0.0'), -1, 'major wins');
    assert.strictEqual(compareVersions('1.0.0-rc.1', '1.0.0'), -1, 'a prerelease is below its release');
    assert.strictEqual(compareVersions('1.0.0', '1.0.0-rc.1'), 1, 'and the release is above it');
    assert.strictEqual(compareVersions('1.0.0-rc.2', '1.0.0-rc.10'), -1, 'numeric prerelease parts compare as numbers');
  });

  test('prereleases order by semver: numbers below words, a longer set above its prefix', () => {
    assert.strictEqual(compareVersions('1.0.0-1', '1.0.0-alpha'), -1, 'a numeric identifier is below an alphanumeric one');
    assert.strictEqual(compareVersions('1.0.0-alpha', '1.0.0-beta'), -1, 'words compare in ASCII order');
    assert.strictEqual(compareVersions('1.0.0-alpha', '1.0.0-alpha.1'), -1, 'a longer set is above its prefix');
    assert.strictEqual(compareVersions('1.0.0+build.5', '1.0.0'), 0, 'build metadata carries no order');
  });

  test('a dotted number with missing parts reads them as 0', () => {
    assert.strictEqual(compareVersions('2.1', '2.1.0'), 0, 'two parts equal three with a zero');
    assert.ok(compareVersions('2.1.220', '2.1.99') > 0, '220 is newer than 99');
    assert.ok(compareVersions('2.2', '2.1.9') > 0, 'the minor wins over a missing patch');
  });

  test('something that is no version at all is a loud error', () => {
    assert.throws(() => compareVersions('latest', '1.0.0'), /latest/, 'names the value');
  });
});

describe('semver: isSemver', () => {
  test('three numbers, an optional prerelease and build, and nothing shorter', () => {
    assert.ok(isSemver('1.2.3'), 'the plain shape');
    assert.ok(isSemver('1.0.0-rc.1+sha.5'), 'a prerelease and a build');
    assert.ok(!isSemver('1.0'), 'two parts are no semver');
    assert.ok(!isSemver('v1.0.0'), 'a leading v is no semver');
  });
});
