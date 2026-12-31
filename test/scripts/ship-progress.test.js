// Tests for workflow/ship/progress.js through the ship program: `.workkit/state/ship.json`
// records each step done and each hook's result, a rerun with the same inputs resumes there and
// retries only a failed hook, and where the file and the world disagree the world wins. Each
// of those cases runs the program twice in one world (test/lib/ship-world.js), an after hook failing
// once. A version a ship here published is never published again, though npm does not show it yet: the
// world's npm shows only what `taken` names. An after hook that failed is run again by the next ship, whatever its
// inputs. A progress file that cannot be read stops the ship.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { skipWithoutModes } = require('../lib/platform');
const {
  MESSAGE, mkShipWorld, ship, orderOf, headOf, originHas, originSubjects, storedMessage, ghCallsOf, dirty, progressOf, failOnce, noting,
  versionSeen, rootOf,
} = require('../lib/ship-world');
const { plantPass, heldLines } = require('../lib/ship-pass');

describe('ship progress: a failed after hook', () => {
  test('a failing afterPush: the push stands, no later stage runs, ship.json marks the hook failed, exit 1; the rerun retries only that hook, then goes on', () => {
    const w = mkShipWorld({
      hooks: (g) => ({
        ...noting('beforeCommit', 'afterCommit', 'beforePush', 'afterShip')(g),
        afterPush: [failOnce(g, 'afterPush')],
      }),
    });
    dirty(w);
    const stopped = ship(w, 'push', ['--close', '5']);
    assert.strictEqual(stopped.code, 1, `exit 1, got: ${stopped.all}`);
    assert.match(stopped.all, /^ship: .+ stands; an afterPush hook failed$/m, 'the after-hook line');
    const head = headOf(w);
    assert.strictEqual(originHas(w, 'main'), head, 'the push stands');
    assert.deepStrictEqual(orderOf(w, 'close', 'afterShip'), [], 'no close and no afterShip');
    const marks = Object.entries(progressOf(w).hooks).filter(([key]) => key.startsWith('afterPush@'));
    assert.deepStrictEqual(marks.map(([, result]) => result), ['failed'], `ship.json marks afterPush failed, got: ${JSON.stringify(progressOf(w))}`);

    const ranBefore = w.order().length;
    const resumed = ship(w, 'push', ['--close', '5']);
    assert.strictEqual(resumed.code, 0, `the rerun exits 0, got: ${resumed.all}`);
    const second = w.order().slice(ranBefore).filter((l) => !['test', 'ci'].includes(l));
    assert.deepStrictEqual(second.filter((l) => !l.startsWith('close ')), ['afterPush', 'afterShip'], 'only the failed hook ran again, then the ship went on');
    assert.strictEqual(second.some((l) => l.startsWith('close #5')), true, `the close ran on the rerun, got: ${second.join(' | ')}`);
    assert.strictEqual(headOf(w), head, 'no second commit');
    assert.strictEqual(progressOf(w), null, 'ship.json is gone once the run ends at its stage');
  });
});

describe('ship progress: npm does not show a published version yet', () => {
  test('a failing afterPublish: the rerun publishes nothing again, says so, and retries only that hook', () => {
    const w = mkShipWorld({ publishable: true, hooks: (g) => ({ beforePublish: [g.note('beforePublish')], afterPublish: [failOnce(g, 'afterPublish')] }) });
    dirty(w);
    const stopped = ship(w, 'publish');
    assert.strictEqual(stopped.code, 1, `exit 1, got: ${stopped.all}`);
    assert.match(stopped.all, /^ship: the publish of 1 package stands; an afterPublish hook failed$/m, 'the after-hook line');

    const resumed = ship(w, 'publish');
    assert.strictEqual(resumed.code, 0, `the rerun exits 0, got: ${resumed.all}`);
    assert.match(resumed.all, /^ship: skipped fixture 1\.1\.0 already published by a ship here$/m, 'the skip line');
    assert.deepStrictEqual(orderOf(w, 'beforePublish', 'publish', 'afterPublish'), ['beforePublish', 'publish fixture', 'afterPublish failed', 'afterPublish'],
      'one publish, then only the failed hook again');
  });

  test('a deploy after a ship that ended: a deploy grant alone is enough, and the package is not published again', () => {
    const w = mkShipWorld({ publishable: true, scripts: { deploy: 'node mark.js deploy' } });
    dirty(w);
    const shipped = ship(w, 'publish');
    assert.strictEqual(shipped.code, 0, `the ship exits 0, got: ${shipped.all}`);
    assert.deepStrictEqual(progressOf(w), { published: { fixture: '1.1.0' }, left: [] }, 'ship.json keeps what was published alone');
    plantPass(w, 'ship', `shipped ${rootOf(w)}`, 'deploy');
    const deployed = ship(w, 'deploy', [], { input: '' });
    assert.strictEqual(deployed.code, 0, `the deploy exits 0, got: ${deployed.all}`);
    assert.deepStrictEqual(orderOf(w, 'publish', 'deploy'), ['publish fixture', 'deploy'], 'one publish, then the deploy');
    assert.deepStrictEqual(heldLines(w), ['ship', `shipped ${rootOf(w)}`], 'the deploy used up');
  });

  test('two packages, the second refused by npm: the rerun tries the second alone', () => {
    const pack = (name) => `${JSON.stringify({ name, version: '1.1.0', private: false, files: ['index.js'] })}\n`;
    const w = mkShipWorld({
      failPublish: 'two',
      files: {
        'package.json': `${JSON.stringify({ name: 'fixture', version: '1.1.0', private: true, workspaces: ['packages/*'], scripts: { test: 'node mark.js test' } }, null, 2)}\n`,
        'packages/one/package.json': pack('one'),
        'packages/two/package.json': pack('two'),
      },
    });
    dirty(w);
    const tried = () => w.npmCalls().filter(([verb]) => verb === 'publish').map((argv) => argv[1]);
    assert.strictEqual(ship(w, 'publish').code, 1, 'the first run stops at the second package');
    assert.deepStrictEqual(tried(), ['--workspace=one', '--workspace=two'], 'both were tried');
    assert.strictEqual(ship(w, 'publish').code, 1, 'npm refuses it again');
    assert.deepStrictEqual(tried(), ['--workspace=one', '--workspace=two', '--workspace=two'], 'the second alone was tried again');
  });

  test('the next version of the package is published', () => {
    const w = mkShipWorld({ publishable: true });
    dirty(w);
    assert.strictEqual(ship(w, 'publish').code, 0, 'the first version');
    plantPass(w, 'ship');
    dirty(w, 'sub/next.md');
    const next = ship(w, 'publish', ['--version', '1.2.0']);
    assert.strictEqual(next.code, 0, `exit 0, got: ${next.all}`);
    assert.deepStrictEqual(orderOf(w, 'publish'), ['publish fixture', 'publish fixture'], 'each version once');
    assert.deepStrictEqual(progressOf(w), { published: { fixture: '1.2.0' }, left: [] }, 'one version kept per package');
  });
});

// The message of a second ship, so its inputs are not the first one's.
const OTHER = 'docs: another note\n';
/** The CHANGELOG with a new entry under [Unreleased], so a next version has one to move. */
const newEntry = (w) => {
  const text = fs.readFileSync(path.join(w.repo, 'CHANGELOG.md'), 'utf8');
  w.write('CHANGELOG.md', text.replace('## [Unreleased]\n', '## [Unreleased]\n\n### Fixed\n\n- (no issue) - Another fix.\n'));
};

describe('ship progress: an after hook an earlier ship failed at', () => {
  test('a failing afterRelease, then the next version: the hook runs again for the version it failed for, before the new one\'s', () => {
    const w = mkShipWorld({ hooks: (g) => ({ afterRelease: [versionSeen(g, 'afterRelease'), failOnce(g, 'second')] }) });
    dirty(w);
    assert.strictEqual(ship(w, 'release', ['--version', '1.2.0']).code, 1, 'the first ship stops at the failed afterRelease');
    newEntry(w);
    const next = ship(w, 'release', ['--version', '1.3.0'], { input: OTHER });
    assert.strictEqual(next.code, 0, `exit 0, got: ${next.all}`);
    assert.match(next.all, /^ship: running an earlier ship's afterRelease hooks for 1\.2\.0, which failed$/m, 'the line saying why');
    assert.deepStrictEqual(orderOf(w, 'afterRelease', 'second'), [
      'afterRelease 1.2.0 v1.2.0 v1.1.0', 'second failed', 'afterRelease 1.2.0 v1.2.0 v1.1.0', 'second', 'afterRelease 1.3.0 v1.3.0 v1.2.0', 'second',
    ], 'the older version first, each once');
    assert.strictEqual(progressOf(w), null, 'nothing is left');
  });

  test('a hook that fails again: the new ship does all its own steps, its afterShip and the end of its grant among them, exits 0 with one line naming it, and the hook stays recorded', () => {
    const w = mkShipWorld({ hooks: (g) => ({ afterRelease: ['[ "$WORKKIT_VERSION" != 1.2.0 ]'], afterShip: [versionSeen(g, 'afterShip')] }) });
    dirty(w);
    assert.strictEqual(ship(w, 'release', ['--version', '1.2.0']).code, 1, 'the first ship stops at the failed afterRelease');
    newEntry(w);
    const next = ship(w, 'release', ['--version', '1.3.0'], { input: OTHER });
    assert.strictEqual(next.code, 0, `exit 0, got: ${next.all}`);
    assert.match(next.all, /^ship: an earlier ship's afterRelease hooks for 1\.2\.0 failed again; the next ship runs them again$/m, 'the line naming it');
    assert.strictEqual(originSubjects(w)[0], 'chore(release): 1.3.0', 'the new version went out all the same');
    assert.deepStrictEqual(orderOf(w, 'afterShip'), ['afterShip 1.3.0 v1.3.0 v1.2.0'], 'its own afterShip ran');
    assert.deepStrictEqual(heldLines(w), ['ship', `shipped ${rootOf(w)}`], 'the grant ended with its steps');
    assert.deepStrictEqual(progressOf(w), { published: {}, left: ['afterRelease@1.2.0'] }, 'ship.json holds that hook alone');
  });

  for (const { event, first, next, version } of [
    { event: 'afterPush', first: 'push', next: 'deploy', version: [] },
    { event: 'afterPublish', first: 'publish', next: 'deploy', version: [] },
    { event: 'afterRelease', first: 'release', next: 'deploy', version: ['--version', '1.2.0'] },
  ]) {
    test(`a failing ${event} where the next ship finds that step standing: tried once more, and the steps after it still run`, () => {
      const w = mkShipWorld({ publishable: true, scripts: { deploy: 'node mark.js deploy' }, hooks: (g) => ({ [event]: [g.note(event), 'exit 1'] }) });
      dirty(w);
      assert.strictEqual(ship(w, first, version).code, 1, `the first ship stops at the failed ${event}`);
      const other = ship(w, next, version, { input: '' });
      assert.strictEqual(other.code, 0, `exit 0, got: ${other.all}`);
      assert.match(other.all, new RegExp(`^ship: an earlier ship's ${event} hooks(?: for 1\\.\\d\\.0)? failed again; the next ship runs them again$`, 'm'), 'its one line');
      assert.deepStrictEqual(orderOf(w, event, 'deploy'), [event, event, 'deploy'], 'once in each ship, then the deploy');
    });
  }

  test('the same ship again to an earlier stage: the failed hook stays recorded, and the next ship that reaches it runs it', () => {
    const w = mkShipWorld({ publishable: true, hooks: (g) => ({ afterPublish: [failOnce(g, 'afterPublish')] }) });
    dirty(w);
    assert.strictEqual(ship(w, 'publish').code, 1, 'the first ship stops at the failed afterPublish');
    assert.strictEqual(ship(w, 'push').code, 0, 'the same ship to its push exits 0');
    assert.deepStrictEqual(progressOf(w).left, ['afterPublish@1.1.0'], 'ship.json still holds it');
    assert.strictEqual(ship(w, 'publish').code, 0, 'the next publish exits 0');
    assert.deepStrictEqual(orderOf(w, 'afterPublish'), ['afterPublish failed', 'afterPublish'], 'the hook ran again');
  });

  test('a ship that ends before the hook\'s stage: the hook does not run and stays recorded, and the next ship that reaches it runs it', () => {
    const w = mkShipWorld({ publishable: true, hooks: (g) => ({ afterPublish: [failOnce(g, 'afterPublish')] }) });
    dirty(w);
    assert.strictEqual(ship(w, 'publish').code, 1, 'the first ship stops at the failed afterPublish');
    dirty(w, 'sub/next.md');
    const commit = ship(w, 'commit', [], { input: OTHER });
    assert.strictEqual(commit.code, 0, `the commit exits 0, got: ${commit.all}`);
    assert.deepStrictEqual(orderOf(w, 'afterPublish'), ['afterPublish failed'], 'a commit runs no publish hook');
    assert.deepStrictEqual(progressOf(w).left, ['afterPublish@1.1.0'], 'ship.json still holds it');
    const other = ship(w, 'publish', [], { input: '' });
    assert.strictEqual(other.code, 0, `exit 0, got: ${other.all}`);
    assert.deepStrictEqual(orderOf(w, 'publish', 'afterPublish'), ['publish fixture', 'afterPublish failed', 'afterPublish'], 'the hook alone ran again, once');
    assert.deepStrictEqual(progressOf(w).left, [], 'nothing is left');
  });

  test('an afterPush only the next commit can make pass: it fails again first, passes after the new push, and the ship exits 0', () => {
    const w = mkShipWorld({ hooks: (g) => ({ afterPush: [g.note('afterPush'), 'git cat-file -e HEAD:sub/fixed.md'] }) });
    dirty(w);
    assert.strictEqual(ship(w, 'push').code, 1, 'the first ship stops at the failed afterPush');
    dirty(w, 'sub/fixed.md');
    const fixed = ship(w, 'push', [], { input: OTHER });
    assert.strictEqual(fixed.code, 0, `exit 0, got: ${fixed.all}`);
    assert.strictEqual(orderOf(w, 'afterPush').length, 3, 'the first ship\'s, that one again, and the new push\'s');
    assert.strictEqual(progressOf(w), null, 'nothing is left');
  });

  test('an afterShip that failed with no version, then passes for a version: nothing is left', () => {
    const w = mkShipWorld({ hooks: () => ({ afterShip: ['[ -n "$WORKKIT_VERSION" ]'] }) });
    dirty(w);
    assert.strictEqual(ship(w, 'push').code, 1, 'the first ship ends at the failed afterShip');
    const next = ship(w, 'release', ['--version', '1.2.0'], { input: OTHER });
    assert.strictEqual(next.code, 0, `exit 0, got: ${next.all}`);
    assert.strictEqual(progressOf(w), null, 'nothing is left');
  });

  test('a failing afterShip, then the next version: afterShip runs again for the version it failed for, then for its own', () => {
    const w = mkShipWorld({ hooks: (g) => ({ afterShip: [versionSeen(g, 'afterShip'), failOnce(g, 'second')] }) });
    dirty(w);
    assert.strictEqual(ship(w, 'release', ['--version', '1.2.0']).code, 1, 'the first ship ends at the failed afterShip');
    newEntry(w);
    const next = ship(w, 'release', ['--version', '1.3.0'], { input: OTHER });
    assert.strictEqual(next.code, 0, `exit 0, got: ${next.all}`);
    assert.deepStrictEqual(orderOf(w, 'afterShip'), [
      'afterShip 1.2.0 v1.2.0 v1.1.0', 'afterShip 1.2.0 v1.2.0 v1.1.0', 'afterShip 1.3.0 v1.3.0 v1.2.0',
    ], 'the older version first');
  });
});

describe('ship progress: a ship.json that is there and cannot be read', () => {
  test('case 19: the ship stops before its commit, names the file and leaves it as it is', { skip: skipWithoutModes('a mode-000 file is still readable') }, () => {
    const w = mkShipWorld();
    dirty(w);
    const base = headOf(w);
    const file = path.join(w.repo, '.workkit', 'state', 'ship.json');
    const text = `${JSON.stringify({ inputs: {}, steps: { commit: base }, hooks: {} })}\n`;
    fs.writeFileSync(file, text);
    fs.chmodSync(file, 0o000);
    const stopped = ship(w, 'commit');
    assert.notStrictEqual(stopped.code, 0, `the ship fails, got: ${stopped.all}`);
    assert.match(stopped.all, /[\\/]\.workkit[\\/]state[\\/]ship\.json/, 'naming the file');
    assert.strictEqual(headOf(w), base, 'no commit was made');
    fs.chmodSync(file, 0o600);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), text, 'the file as it was');
  });
});

describe('ship progress: the world wins', () => {
  test('a rerun whose ship.json says committed but HEAD lacks that sha: the ship commits again', () => {
    const w = mkShipWorld({ hooks: (g) => ({ afterCommit: [failOnce(g, 'afterCommit')] }) });
    dirty(w);
    const base = headOf(w);
    const stopped = ship(w, 'commit');
    assert.strictEqual(stopped.code, 1, `the first run stops at the failed afterCommit, got: ${stopped.all}`);
    assert.ok(Object.values(progressOf(w).steps).includes(headOf(w)), `ship.json records the commit, got: ${JSON.stringify(progressOf(w))}`);
    w.git('reset', '-q', '--soft', base);

    const rerun = ship(w, 'commit');
    assert.strictEqual(rerun.code, 0, `the rerun exits 0, got: ${rerun.all}`);
    const head = headOf(w);
    assert.notStrictEqual(head, base, 'a commit landed');
    assert.strictEqual(headOf(w, 'HEAD~1'), base, 'on the base HEAD held');
    assert.strictEqual(storedMessage(w), MESSAGE, 'with the ship\'s message');
    assert.deepStrictEqual(orderOf(w, 'afterCommit'), ['afterCommit failed', 'afterCommit'], 'afterCommit ran for the new commit');
  });

  test('a rerun whose ship.json names a commit reset away, the tree clean: the close comment names HEAD\'s work commit, never the stale one', () => {
    const w = mkShipWorld({ hooks: (g) => ({ afterCommit: [failOnce(g, 'afterCommit')] }) });
    dirty(w);
    const base = headOf(w);
    const stopped = ship(w, 'push', ['--close', '5']);
    assert.strictEqual(stopped.code, 1, `the first run stops at the failed afterCommit, got: ${stopped.all}`);
    const stale = headOf(w);
    assert.strictEqual(progressOf(w).steps.commit, stale, `ship.json records the commit, got: ${JSON.stringify(progressOf(w))}`);
    w.git('reset', '-q', '--hard', base);

    const rerun = ship(w, 'push', ['--close', '5']);
    assert.strictEqual(rerun.code, 0, `the rerun exits 0, got: ${rerun.all}`);
    assert.strictEqual(headOf(w), base, 'no commit was made');
    assert.deepStrictEqual(ghCallsOf(w, 'issue', 'close'), [
      ['issue', 'close', '5', '--comment', `Shipped in ${base.slice(0, 7)}: see CHANGELOG [Unreleased].`],
    ], `the close names HEAD's work commit, not ${stale.slice(0, 7)}`);
  });
});
