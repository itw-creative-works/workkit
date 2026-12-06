// Tests for workflow/changelog/changelog-links.js's commitsByLine: the commit
// that wrote each committed line of a file, the link a release gives an entry
// no commit closes. The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  cleanup, git, CHANGELOG, mkRepo,
} = require('./helpers');

const { commitsByLine } = require('../../../workflow/changelog/changelog-links');

const FIRST = '- [#4](../../issues/4) - The first entry, long enough to be followed.';
const SECOND = '- [#5](../../issues/5) - The second entry, long enough to be followed.';

describe('changelog-links: the commit that wrote each line', () => {
  test('a committed line maps to the commit that wrote it; a line not committed yet is absent', () => {
    const { dir } = mkRepo(CHANGELOG(FIRST), []);
    const initial = git(dir, 'rev-parse', '--short', 'HEAD');
    const file = path.join(dir, 'CHANGELOG.md');
    fs.appendFileSync(file, `${SECOND}\n`);
    git(dir, 'commit', '-qam', 'feat: five, code only');
    const later = git(dir, 'rev-parse', '--short', 'HEAD');
    fs.appendFileSync(file, '- [#6](../../issues/6) - Not committed yet.\n');
    const byLine = commitsByLine(file, dir);
    assert.deepStrictEqual([byLine.get(7), byLine.get(8), byLine.has(9)], [initial, later, false], 'line 7 the first commit, line 8 the later one, line 9 none');
    cleanup(dir);
  });

  test('a line a later commit moved within the file keeps the commit that wrote it', () => {
    const { dir } = mkRepo(CHANGELOG(FIRST, SECOND), []);
    const initial = git(dir, 'rev-parse', '--short', 'HEAD');
    const file = path.join(dir, 'CHANGELOG.md');
    fs.writeFileSync(file, CHANGELOG(SECOND, FIRST));
    git(dir, 'commit', '-qam', 'chore: reorder the entries');
    const byLine = commitsByLine(file, dir);
    assert.deepStrictEqual([byLine.get(7), byLine.get(9)], [initial, initial], 'both entries still name the commit that wrote them');
    cleanup(dir);
  });

  test('a file git does not track has no committed line', () => {
    const { dir } = mkRepo(CHANGELOG(FIRST), []);
    const file = path.join(dir, 'NEW.md');
    fs.writeFileSync(file, `${FIRST}\n`);
    assert.strictEqual(commitsByLine(file, dir).size, 0, 'an empty map');
    cleanup(dir);
  });
});
