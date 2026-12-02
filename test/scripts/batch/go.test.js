// Tests for `workkit batch go <n>...`: the owner's go sets each named waiting
// batch to building; one already building or complete is said and passed over, so
// a second go equals the first; a number the plan lacks writes nothing. Each case
// runs the verb whole against the fake GitHub in ./helpers.js.

const { describe, test, expect } = require('../../lib/harness');
const {
  mkBatchWorld, ghIssue, issue, batchOf, said, outLines, APP,
} = require('./helpers');

describe('workkit batch go', () => {
  test('batches 2 and 3 waiting: go 2 3 sets both building and prints one line for each', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(2, ['status:specced']), ghIssue(3, ['status:inbox'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'waiting', issue(2)), batchOf('c', 'waiting', issue(3))] } },
    });
    const res = world.run(['go', '2', '3']);
    expect(res.code, `go exits 0 (${said(res)})`).toBe(0);
    expect(world.plan()).toEqual({ batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'building', issue(2)), batchOf('c', 'building', issue(3))] });
    expect(outLines(res)).toEqual(['batch 2 b: building', 'batch 3 c: building']);
  });

  test('batch 1 waiting and batch 2 building: after go 1 the line is [Batch 1/2 building]', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:specced']), ghIssue(2, ['status:specced'])] },
      plans: { app: { batches: [batchOf('a', 'waiting', issue(1)), batchOf('b', 'building', issue(2))] } },
    });
    const res = world.run(['go', '1']);
    expect(res.code, `go exits 0 (${said(res)})`).toBe(0);
    const shown = world.run(['show']);
    expect(shown.code, `show exits 0 (${said(shown)})`).toBe(0);
    expect(outLines(shown).at(-1)).toBe('[Batch 1/2 building]');
  });

  test('batch 1 building and batch 2 complete: go 1 2 leaves the plan\'s text the same, says one line for each, and exits 0', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(2, ['status:qa'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'complete', issue(2))] } },
    });
    const before = world.planText();
    const res = world.run(['go', '1', '2']);
    expect(res.code, `go exits 0 (${said(res)})`).toBe(0);
    expect(world.planText(), 'the plan file as it was').toBe(before);
    const text = `${res.out}${res.err}`;
    for (const line of ['batch 1 is building, so the go changes nothing', 'batch 2 is complete, so the go changes nothing']) {
      expect(text.split('\n').filter((l) => l.includes(line)), `${line} (${said(res)})`).toHaveLength(1);
    }
  });

  test('a plan of four batches: go 2 9 is refused with there is no batch 9; the plan holds 4, and batch 2 stays waiting', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [1, 2, 3, 4].map((n) => ghIssue(n, ['status:specced'])) },
      plans: { app: { batches: [1, 2, 3, 4].map((n) => batchOf(`app#${n}`, 'waiting', issue(n))) } },
    });
    const before = world.planText();
    const res = world.run(['go', '2', '9']);
    expect(res.code !== 0, `refused (${said(res)})`).toBe(true);
    expect(res.err, said(res)).toContain('there is no batch 9; the plan holds 4');
    expect(world.plan().batches[1], 'batch 2').toEqual(batchOf('app#2', 'waiting', issue(2)));
    expect(world.planText(), 'the plan file as it was').toBe(before);
  });

  test('a listed issue read closed and go 2 9: refused, and the catch-up is not written either', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:qa'], 'closed'), ...[2, 3, 4].map((n) => ghIssue(n, ['status:specced']))] },
      plans: { app: { batches: [1, 2, 3, 4].map((n) => batchOf(`app#${n}`, 'waiting', issue(n))) } },
    });
    const before = world.planText();
    const res = world.run(['go', '2', '9']);
    expect(res.code !== 0, `refused (${said(res)})`).toBe(true);
    expect(world.planText(), 'the plan file as it was, batch 1 still there').toBe(before);
  });

  test('go two: the usage line, exit 2, and nothing written', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:specced'])] },
      plans: { app: { batches: [batchOf('app#1', 'waiting', issue(1))] } },
    });
    const before = world.planText();
    const res = world.run(['go', 'two']);
    expect(res.code, `exit 2 (${said(res)})`).toBe(2);
    expect(res.err, said(res)).toContain('batch: usage: workkit batch go <n>...');
    expect(world.planText(), 'the plan file as it was').toBe(before);
  });
});
