// Tests for workflow/ship/progress.js through the ship program: `.workkit/state/ship.json`
// records each step done and each hook's result, a rerun with the same inputs resumes there and
// retries only a failed hook, and where the file and the world disagree the world wins. Each
// case runs the program twice in one world (test/lib/ship-world.js), an after hook failing once.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const {
  MESSAGE, mkShipWorld, runShip, orderOf, headOf, originHas, storedMessage, dirty, progressOf, failOnce, noting,
} = require('../lib/ship-world');

const ship = (w, stage, args = []) => runShip(w, stage, args, { input: MESSAGE });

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

describe('ship progress: the world wins', () => {
  test('a rerun whose ship.json says committed but HEAD lacks that sha: the ship commits again', () => {
    const w = mkShipWorld({ hooks: (g) => ({ afterCommit: [failOnce(g, 'afterCommit')] }) });
    dirty(w);
    const base = headOf(w);
    const stopped = ship(w, 'commit');
    assert.strictEqual(stopped.code, 1, `the first run stops at the failed afterCommit, got: ${stopped.all}`);
    const recorded = headOf(w);
    assert.ok(Object.values(progressOf(w).steps).includes(recorded), `ship.json records the commit, got: ${JSON.stringify(progressOf(w))}`);
    w.git('reset', '-q', '--soft', base);

    const rerun = ship(w, 'commit');
    assert.strictEqual(rerun.code, 0, `the rerun exits 0, got: ${rerun.all}`);
    const head = headOf(w);
    assert.notStrictEqual(head, base, 'a commit landed');
    assert.notStrictEqual(head, recorded, 'a new commit, not the one ship.json named');
    assert.strictEqual(headOf(w, 'HEAD~1'), base, 'on the base HEAD held');
    assert.strictEqual(storedMessage(w), MESSAGE, 'with the ship\'s message');
    assert.deepStrictEqual(orderOf(w, 'afterCommit'), ['afterCommit failed', 'afterCommit'], 'afterCommit ran for the new commit');
  });
});
