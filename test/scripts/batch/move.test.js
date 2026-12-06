// Tests for `workkit batch move <n> <place>`: batch n moves to a place, a number
// or `last`, both in the plan; a number the plan lacks writes nothing, a place
// that is neither is the usage line, and a move to its own place changes nothing;
// a move across the complete line holds until a catch-up turns a batch complete or back.
// Each case runs the verb whole against the fake GitHub in ./helpers.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  mkBatchWorld, ghIssue, issue, batchOf, said, APP,
} = require('./helpers');

// Four batches of one issue each, every issue specced, so no catch-up moves a status.
const BOARD = { [APP]: [1, 2, 3, 4].map((n) => ghIssue(n, ['status:specced'])) };
const [A, B, C, D] = [['a', 1], ['b', 2], ['c', 3], ['d', 4]].map(([name, n]) => batchOf(name, 'waiting', issue(n)));
const FOUR = { batches: [A, B, C, D] };

describe('workkit batch move', () => {
  test('four batches: move 1 last gives 2, 3, 4, 1 and prints the moved batch at its place; move 4 1 next gives 1, 2, 3, 4 again', () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: FOUR } });
    const last = world.run(['move', '1', 'last']);
    assert.strictEqual(last.code, 0, `move 1 last exits 0 (${said(last)})`);
    assert.deepStrictEqual(world.plan(), { batches: [B, C, D, A] }, 'after move 1 last');
    assert.ok(last.out.includes('batch 4 a: app#1'), said(last));
    const back = world.run(['move', '4', '1']);
    assert.strictEqual(back.code, 0, `move 4 1 exits 0 (${said(back)})`);
    assert.deepStrictEqual(world.plan(), FOUR, 'after move 4 1');
  });

  test('move 5 1 and move 1 0: each refused naming the number and the plan\'s count, and nothing written', () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: FOUR } });
    const before = world.planText();
    for (const [args, named] of [[['move', '5', '1'], 'there is no batch 5; the plan holds 4'], [['move', '1', '0'], 'there is no batch 0; the plan holds 4']]) {
      const res = world.run(args);
      assert.notStrictEqual(res.code, 0, `${args.join(' ')} is refused (${said(res)})`);
      assert.ok(res.err.includes(named), said(res));
      assert.strictEqual(world.planText(), before, `${args.join(' ')}: the plan file as it was`);
    }
  });

  test('a listed issue read closed and move 1 9: refused, and the catch-up is not written either', () => {
    const board = { [APP]: [ghIssue(1, ['status:qa'], 'closed'), ...[2, 3, 4].map((n) => ghIssue(n, ['status:specced']))] };
    const world = mkBatchWorld({ issues: board, plans: { app: FOUR } });
    const before = world.planText();
    const res = world.run(['move', '1', '9']);
    assert.notStrictEqual(res.code, 0, `refused (${said(res)})`);
    assert.strictEqual(world.planText(), before, 'the plan file as it was, batch 1 still there');
  });

  test('move 1 end: the usage line, exit 2, and nothing written', () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: FOUR } });
    const before = world.planText();
    const res = world.run(['move', '1', 'end']);
    assert.strictEqual(res.code, 2, `exit 2 (${said(res)})`);
    assert.ok(res.err.includes('usage: workkit batch move <n> <place>'), said(res));
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('move 2 2: exit 0 and the plan\'s text is the same', () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: FOUR } });
    const before = world.planText();
    const res = world.run(['move', '2', '2']);
    assert.strictEqual(res.code, 0, `exit 0 (${said(res)})`);
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });
});

describe('workkit batch move across the complete line', () => {
  const [CA, CB] = [['a', 1], ['b', 2]].map(([name, n]) => batchOf(name, 'complete', issue(n)));
  const [BC, BD] = [['c', 3], ['d', 4]].map(([name, n]) => batchOf(name, 'building', issue(n)));
  const board = (cAt) => ({ [APP]: [[1, 'status:qa'], [2, 'status:qa'], [3, cAt], [4, 'status:building']].map(([n, label]) => ghIssue(n, [label])) });

  test('complete a, complete b, building c, building d, and GitHub changing no status: move 4 1 writes d, a, b, c, and a show after keeps it', () => {
    const world = mkBatchWorld({ issues: board('status:building'), plans: { app: { batches: [CA, CB, BC, BD] } } });
    const moved = world.run(['move', '4', '1']);
    assert.strictEqual(moved.code, 0, `move 4 1 exits 0 (${said(moved)})`);
    assert.deepStrictEqual(world.plan(), { batches: [BD, CA, CB, BC] }, 'after move 4 1');
    const shown = world.run(['show']);
    assert.strictEqual(shown.code, 0, `show exits 0 (${said(shown)})`);
    assert.deepStrictEqual(world.plan(), { batches: [BD, CA, CB, BC] }, 'after show');
  });

  test('building d, complete a, complete b, building c, and c\'s issue at status:qa: a show writes a, b, c, d with c complete', () => {
    const world = mkBatchWorld({ issues: board('status:qa'), plans: { app: { batches: [BD, CA, CB, BC] } } });
    const shown = world.run(['show']);
    assert.strictEqual(shown.code, 0, `show exits 0 (${said(shown)})`);
    assert.deepStrictEqual(world.plan(), { batches: [CA, CB, batchOf('c', 'complete', issue(3)), BD] }, 'after show, c complete and the complete batches first');
  });
});
