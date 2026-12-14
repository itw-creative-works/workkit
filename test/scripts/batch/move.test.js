// Tests for `workkit batch move <n> <place>`: batch n of the shown plan goes right ahead of the batch
// shown at a place ahead of it, right behind one shown behind it, or, for `last`, behind the plan's last;
// a number or a place the list lacks, or whose batch left, writes nothing, and a place that is neither is the
// usage line; a batch of another status is no target, and a move holds through the next catch-up. What the
// list means once the plan has changed, and what a move does to it: ./list.test.js.
// Each case runs the verb whole against the fake GitHub in ./helpers.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  mkBatchWorld, shownWorld, ghIssue, issue, batchOf, UNLISTED, idsOn, said, outLines, APP,
} = require('./helpers');

// Four batches of one issue each, every issue specced, so no catch-up moves a status.
const BOARD = { [APP]: [1, 2, 3, 4].map((n) => ghIssue(n, ['status:specced'])) };
const [A, B, C, D] = [['a', 1], ['b', 2], ['c', 3], ['d', 4]].map(([name, n]) => batchOf(name, 'waiting', issue(n)));
const FOUR = { batches: [A, B, C, D] };

describe('workkit batch move', () => {
  test('four batches: move 1 last gives 2, 3, 4, 1 and prints the moved batch by its name; after a show, move 4 1 gives 1, 2, 3, 4 again', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: FOUR } });
    const last = world.run(['move', '1', 'last']);
    assert.strictEqual(last.code, 0, `move 1 last exits 0 (${said(last)})`);
    assert.deepStrictEqual(world.plan(), { batches: [B, C, D, A] }, 'after move 1 last');
    assert.deepStrictEqual(outLines(last), ['a: app#1'], said(last));
    world.show();
    const back = world.run(['move', '4', '1']);
    assert.strictEqual(back.code, 0, `move 4 1 exits 0 (${said(back)})`);
    assert.deepStrictEqual(world.plan(), FOUR, 'after move 4 1');
  });

  test('four batches: move 2 4 and move 2 last each give 1, 3, 4, 2', () => {
    for (const place of ['4', 'last']) {
      const world = shownWorld({ issues: BOARD, plans: { app: FOUR } });
      const res = world.run(['move', '2', place]);
      assert.strictEqual(res.code, 0, `move 2 ${place} exits 0 (${said(res)})`);
      assert.deepStrictEqual(world.plan(), { batches: [A, C, D, B] }, `after move 2 ${place}`);
    }
  });

  test('move 5 1, move 1 5 and move 1 0, a number or a place the list lacks: each refused naming it, and nothing written', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: FOUR } });
    const before = world.planText();
    for (const [args, n] of [[['move', '5', '1'], 5], [['move', '1', '5'], 5], [['move', '1', '0'], 0]]) {
      const res = world.run(args);
      assert.strictEqual(res.code, 1, `${args.join(' ')}: exit 1 (${said(res)})`);
      assert.ok(res.err.includes(`batch: ${UNLISTED(n)}`), said(res));
      assert.strictEqual(world.planText(), before, `${args.join(' ')}: the plan file as it was`);
    }
  });

  test('batch 1 shipped since the show and move 2 9: refused, and the catch-up is not written either', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: FOUR } });
    world.closeIssue(1);
    const before = world.planText();
    const res = world.run(['move', '2', '9']);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.strictEqual(world.planText(), before, 'the plan file as it was, batch 1 still there');
  });

  test('batch 1 shipped since the plan was shown: move 3 2 puts the batch shown as 3 ahead of the one shown as 2', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: FOUR } });
    world.closeIssue(1);
    const res = world.run(['move', '3', '2']);
    assert.strictEqual(res.code, 0, `exit 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [C, B, D] }, 'c first, then b and d');
    assert.deepStrictEqual(outLines(res), ['c: app#3'], said(res));
  });

  test('batch 2 shipped since the plan was shown: move 2 1 and move 3 2, naming it as the batch and as the place, each say it is no longer in the plan, exit 1, nothing written', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: FOUR } });
    world.closeIssue(2);
    const before = world.planText();
    for (const args of [['move', '2', '1'], ['move', '3', '2']]) {
      const res = world.run(args);
      assert.strictEqual(res.code, 1, `${args.join(' ')}: exit 1 (${said(res)})`);
      assert.ok(res.err.includes('batch: batch 2 is no longer in the plan'), said(res));
      assert.strictEqual(world.planText(), before, `${args.join(' ')}: the plan file as it was`);
    }
  });

  test('move 1 end: the usage line, exit 2, and nothing written', () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: FOUR } });
    const before = world.planText();
    const res = world.run(['move', '1', 'end']);
    assert.strictEqual(res.code, 2, `exit 2 (${said(res)})`);
    assert.ok(res.err.includes('usage: workkit batch move <n> <place>'), said(res));
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('the repo\'s batch.maxBatches 2 and a plan of 3: move 3 1 moves the batch, exit 0, and show, go 1 and remove 2 each exit 0, none with a cap line', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: { batches: [A, B, C] } }, settings: { batch: { maxBatches: 2 } } });
    const moved = world.run(['move', '3', '1']);
    assert.strictEqual(moved.code, 0, `move 3 1 exits 0 (${said(moved)})`);
    assert.ok(!`${moved.out}${moved.err}`.includes('past the cap'), `no cap line (${said(moved)})`);
    assert.deepStrictEqual(world.plan(), { batches: [C, A, B] }, 'after move 3 1');
    for (const args of [['show'], ['go', '1'], ['remove', '2']]) {
      const res = world.run(args);
      assert.strictEqual(res.code, 0, `${args.join(' ')} exits 0 (${said(res)})`);
      assert.ok(!`${res.out}${res.err}`.includes('past the cap'), `${args.join(' ')}: no cap line (${said(res)})`);
    }
  });

  test('a plan whose batches carry ids: move 2 1 moves batch 2 with its id, and every id in the file is the one it had', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: idsOn(FOUR) } });
    const [one, two, three, four] = world.ids();
    const res = world.run(['move', '2', '1']);
    assert.strictEqual(res.code, 0, `exit 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [B, A, C, D] }, 'b first');
    assert.deepStrictEqual(world.ids(), [two, one, three, four], 'the ids moved with their batches');
  });
});

describe('workkit batch move inside a batch\'s group', () => {
  // Complete a, building b, waiting c and d, GitHub agreeing with every status.
  const MIXED_BOARD = { [APP]: [[1, 'status:qa'], [2, 'status:building'], [3, 'status:specced'], [4, 'status:specced']].map(([n, label]) => ghIssue(n, [label])) };
  const DONE = batchOf('a', 'complete', issue(1));
  const IN_HAND = batchOf('b', 'building', issue(2));
  const MIXED = { batches: [DONE, IN_HAND, C, D] };

  test('move 3 1, a waiting batch ahead of the complete one, and move 2 last, the building batch behind the waiting ones: each exit 1 naming the two batches and their statuses, the file as it was', () => {
    const world = shownWorld({ issues: MIXED_BOARD, plans: { app: MIXED } });
    const before = world.planText();
    const rule = 'a batch moves only among those of its own status';
    for (const [args, line] of [[['move', '3', '1'], `batch: c is waiting and a is complete; ${rule}`], [['move', '2', 'last'], `batch: b is building and d is waiting; ${rule}`]]) {
      const res = world.run(args);
      assert.strictEqual(res.code, 1, `${args.join(' ')}: exit 1 (${said(res)})`);
      assert.ok(res.err.split('\n').map((l) => l.trim()).includes(line), `${args.join(' ')} says ${line} (${said(res)})`);
      assert.strictEqual(world.planText(), before, `${args.join(' ')}: the plan file as it was`);
    }
  });

  test('move 4 3, a waiting batch to another waiting one\'s place: the file reads a, b, d, c, and a show after keeps it', () => {
    const world = shownWorld({ issues: MIXED_BOARD, plans: { app: MIXED } });
    const moved = world.run(['move', '4', '3']);
    assert.strictEqual(moved.code, 0, `move 4 3 exits 0 (${said(moved)})`);
    assert.deepStrictEqual(world.plan(), { batches: [DONE, IN_HAND, D, C] }, 'after move 4 3');
    world.show();
    assert.deepStrictEqual(world.plan(), { batches: [DONE, IN_HAND, D, C] }, 'after show');
  });
});
