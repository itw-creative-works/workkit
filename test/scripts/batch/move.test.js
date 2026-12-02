// Tests for `workkit batch move <n> <place>`: batch n moves to a place, a number
// or `last`, both in the plan; a number the plan lacks writes nothing, a place
// that is neither is the usage line, and a move to its own place changes nothing.
// Each case runs the verb whole against the fake GitHub in ./helpers.js.

const { describe, test, expect } = require('../../lib/harness');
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
    expect(last.code, `move 1 last exits 0 (${said(last)})`).toBe(0);
    expect(world.plan(), 'after move 1 last').toEqual({ batches: [B, C, D, A] });
    expect(last.out, said(last)).toContain('batch 4 a: app#1');
    const back = world.run(['move', '4', '1']);
    expect(back.code, `move 4 1 exits 0 (${said(back)})`).toBe(0);
    expect(world.plan(), 'after move 4 1').toEqual(FOUR);
  });

  test('move 5 1 and move 1 0: each refused naming the number and the plan\'s count, and nothing written', () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: FOUR } });
    const before = world.planText();
    for (const [args, named] of [[['move', '5', '1'], 'there is no batch 5; the plan holds 4'], [['move', '1', '0'], 'there is no batch 0; the plan holds 4']]) {
      const res = world.run(args);
      expect(res.code !== 0, `${args.join(' ')} is refused (${said(res)})`).toBe(true);
      expect(res.err, said(res)).toContain(named);
      expect(world.planText(), `${args.join(' ')}: the plan file as it was`).toBe(before);
    }
  });

  test('a listed issue read closed and move 1 9: refused, and the catch-up is not written either', () => {
    const board = { [APP]: [ghIssue(1, ['status:qa'], 'closed'), ...[2, 3, 4].map((n) => ghIssue(n, ['status:specced']))] };
    const world = mkBatchWorld({ issues: board, plans: { app: FOUR } });
    const before = world.planText();
    const res = world.run(['move', '1', '9']);
    expect(res.code !== 0, `refused (${said(res)})`).toBe(true);
    expect(world.planText(), 'the plan file as it was, batch 1 still there').toBe(before);
  });

  test('move 1 end: the usage line, exit 2, and nothing written', () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: FOUR } });
    const before = world.planText();
    const res = world.run(['move', '1', 'end']);
    expect(res.code, `exit 2 (${said(res)})`).toBe(2);
    expect(res.err, said(res)).toContain('usage: workkit batch move <n> <place>');
    expect(world.planText(), 'the plan file as it was').toBe(before);
  });

  test('move 2 2: exit 0 and the plan\'s text is the same', () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: FOUR } });
    const before = world.planText();
    const res = world.run(['move', '2', '2']);
    expect(res.code, `exit 0 (${said(res)})`).toBe(0);
    expect(world.planText(), 'the plan file as it was').toBe(before);
  });
});
