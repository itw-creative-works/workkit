// Tests for workflow/ship/progress.js through the ship program: `.workkit/state/ship.json`
// records each step done and each hook's result, a rerun with the same inputs resumes there and
// retries only a failed hook, and where the file and the world disagree the world wins. Each
// of those cases runs the program twice in one world (test/lib/ship-world.js), an after hook failing
// once. A progress file that cannot be read stops the ship.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { skipWithoutModes } = require('../lib/platform');
const {
  MESSAGE, mkShipWorld, ship, orderOf, headOf, originHas, storedMessage, ghCallsOf, dirty, progressOf, failOnce, noting,
} = require('../lib/ship-world');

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
