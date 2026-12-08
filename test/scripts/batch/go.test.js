// Tests for `workkit batch go <n>...`: the owner's go sets each named waiting
// batch to building; one already building or complete is said and passed over, so
// a second go equals the first; a number the plan lacks writes nothing; a named
// waiting batch holding an issue at status:inbox, or one GitHub could not read, is
// refused alone, exit 1, while the other named batches start. Each case runs the
// verb whole against the fake GitHub in ./helpers.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  mkBatchWorld, ghIssue, issue, batchOf, idsOn, said, outLines, UNREAD, APP,
} = require('./helpers');

// <b> is a batch's number and name, as the lines name it: `2 b`.
const notStarted = (b) => `batch: batch ${b} was not started: a go starts only batches whose every issue is specced`;
const inboxLine = (n, b) => `batch: app#${n} in batch ${b} is at status:inbox: its Spec is not written yet`;

/** Whether `text` holds `first`, then `second` after it. */
const inOrder = (text, first, second) => text.includes(first) && text.indexOf(second, text.indexOf(first) + first.length) >= 0;

describe('workkit batch go', () => {
  test('batches 2 and 3 waiting: go 2 3 sets both building and prints one line for each', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(2, ['status:specced']), ghIssue(3, ['status:specced'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'waiting', issue(2)), batchOf('c', 'waiting', issue(3))] } },
    });
    const res = world.run(['go', '2', '3']);
    assert.strictEqual(res.code, 0, `go exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'building', issue(2)), batchOf('c', 'building', issue(3))] });
    assert.deepStrictEqual(outLines(res), ['batch 2 b: building', 'batch 3 c: building']);
  });

  test('batch 1 waiting and batch 2 building: after go 1 the line is [Batch 1/2 • a • building]', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:specced']), ghIssue(2, ['status:specced'])] },
      plans: { app: { batches: [batchOf('a', 'waiting', issue(1)), batchOf('b', 'building', issue(2))] } },
    });
    const res = world.run(['go', '1']);
    assert.strictEqual(res.code, 0, `go exits 0 (${said(res)})`);
    const shown = world.run(['show']);
    assert.strictEqual(shown.code, 0, `show exits 0 (${said(shown)})`);
    assert.strictEqual(outLines(shown).at(-1), '[Batch 1/2 • a • building]');
  });

  test('batch 1 complete and batch 2 building: go 1 2 leaves the plan\'s text the same, says one line for each, and exits 0', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:qa']), ghIssue(2, ['status:building'])] },
      plans: { app: idsOn({ batches: [batchOf('a', 'complete', issue(1)), batchOf('b', 'building', issue(2))] }) },
    });
    const before = world.planText();
    const res = world.run(['go', '1', '2']);
    assert.strictEqual(res.code, 0, `go exits 0 (${said(res)})`);
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
    const text = `${res.out}${res.err}`;
    for (const line of ['batch 1 a is complete, so the go changes nothing', 'batch 2 b is building, so the go changes nothing']) {
      assert.strictEqual(text.split('\n').filter((l) => l.includes(line)).length, 1, `${line} (${said(res)})`);
    }
  });

  test('a plan of four batches: go 2 9 is refused with there is no batch 9; the plan holds 4, and batch 2 stays waiting', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [1, 2, 3, 4].map((n) => ghIssue(n, ['status:specced'])) },
      plans: { app: { batches: [1, 2, 3, 4].map((n) => batchOf(`app#${n}`, 'waiting', issue(n))) } },
    });
    const before = world.planText();
    const res = world.run(['go', '2', '9']);
    assert.notStrictEqual(res.code, 0, `refused (${said(res)})`);
    assert.ok(res.err.includes('there is no batch 9; the plan holds 4'), said(res));
    assert.deepStrictEqual(world.plan().batches[1], batchOf('app#2', 'waiting', issue(2)), 'batch 2');
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('a listed issue read closed and go 2 9: refused, and the catch-up is not written either', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:qa'], 'closed'), ...[2, 3, 4].map((n) => ghIssue(n, ['status:specced']))] },
      plans: { app: { batches: [1, 2, 3, 4].map((n) => batchOf(`app#${n}`, 'waiting', issue(n))) } },
    });
    const before = world.planText();
    const res = world.run(['go', '2', '9']);
    assert.notStrictEqual(res.code, 0, `refused (${said(res)})`);
    assert.strictEqual(world.planText(), before, 'the plan file as it was, batch 1 still there');
  });

  test('batch 1 shipped since the plan was shown, waiting batches 2 and 3 all specced: go 3 starts the batch that was 3, printed as batch 2, and the batch that was 2 waits', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:qa'], 'closed'), ghIssue(2, ['status:specced']), ghIssue(3, ['status:specced'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'waiting', issue(2)), batchOf('c', 'waiting', issue(3))] } },
    });
    const res = world.run(['go', '3']);
    assert.strictEqual(res.code, 0, `go exits 0 (${said(res)})`);
    assert.deepStrictEqual(outLines(res), ['batch 2 c: building'], said(res));
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('b', 'waiting', issue(2)), batchOf('c', 'building', issue(3))] });
  });

  test('batch 2 shipped since the plan was shown: go 2 says it is no longer in the plan, exits 0, and writes the caught-up plan', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(2, ['status:qa'], 'closed'), ghIssue(3, ['status:specced'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'waiting', issue(2)), batchOf('c', 'waiting', issue(3))] } },
    });
    const res = world.run(['go', '2']);
    assert.strictEqual(res.code, 0, `go exits 0 (${said(res)})`);
    assert.ok(res.err.includes('batch: batch 2 is no longer in the plan, so the go changes nothing'), said(res));
    assert.deepStrictEqual(outLines(res), [], `nothing started (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('a', 'building', issue(1)), batchOf('c', 'waiting', issue(3))] }, 'the caught-up plan');
  });

  test('go two: the usage line, exit 2, and nothing written', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:specced'])] },
      plans: { app: { batches: [batchOf('app#1', 'waiting', issue(1))] } },
    });
    const before = world.planText();
    const res = world.run(['go', 'two']);
    assert.strictEqual(res.code, 2, `exit 2 (${said(res)})`);
    assert.ok(res.err.includes('batch: usage: workkit batch go <n>...'), said(res));
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });
});

describe('workkit batch go: a batch holding an issue not yet specced', () => {
  test('waiting batch 2 of app#2 at status:specced and app#3 at status:inbox: go 2 exits 1 naming app#3 then the closing line, starts nothing, and writes nothing', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(2, ['status:specced']), ghIssue(3, ['status:inbox'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'waiting', issue(2), issue(3))] } },
    });
    const before = world.planText();
    const res = world.run(['go', '2']);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.strictEqual(inOrder(res.err, inboxLine(3, '2 b'), notStarted('2 b')), true, `app#3's line, then the closing line (${said(res)})`);
    assert.ok(!res.err.includes('app#2 in batch 2'), `app#2 is not named (${said(res)})`);
    assert.deepStrictEqual(outLines(res).filter((l) => l.includes('building')), [], 'no building line');
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('waiting batch 2 all specced and waiting batch 3 holding app#3 at status:inbox: go 2 3 starts batch 2, refuses batch 3 naming app#3, and exits 1', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(2, ['status:specced']), ghIssue(3, ['status:inbox'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'waiting', issue(2)), batchOf('c', 'waiting', issue(3))] } },
    });
    const res = world.run(['go', '2', '3']);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.strictEqual(inOrder(res.err, inboxLine(3, '3 c'), notStarted('3 c')), true, `app#3's line, then batch 3's closing line (${said(res)})`);
    assert.deepStrictEqual(outLines(res), ['batch 2 b: building'], said(res));
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'building', issue(2)), batchOf('c', 'waiting', issue(3))] }, 'batch 2 building, batch 3 waiting');
  });

  test('waiting batch 2 holding app#5 then app#4, both at status:inbox: go 2 names both, one line each, in the batch\'s order', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(4, ['status:inbox']), ghIssue(5, ['status:inbox'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'waiting', issue(5), issue(4))] } },
    });
    const res = world.run(['go', '2']);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    const named = res.err.split('\n').map((l) => l.trim()).filter((l) => l.includes('is at status:inbox'));
    assert.deepStrictEqual(named, [inboxLine(5, '2 b'), inboxLine(4, '2 b')], said(res));
  });

  test('waiting batch 2 holding app#2, which GitHub does not answer for: go 2 exits 1 with the catch-up\'s unread line and the could-not-be-read line, and writes nothing', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:building'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'waiting', issue(2))] } },
    });
    const before = world.planText();
    const res = world.run(['go', '2']);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.ok(res.err.includes(UNREAD('app#2')), said(res));
    assert.ok(res.err.includes('batch: app#2 in batch 2 b could not be read, so the go cannot tell it is specced'), said(res));
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('waiting batch 2 of issues at status:specced and status:qa: go 2 exits 0, says batch 2 b: building, and batch 2 is building', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(2, ['status:specced']), ghIssue(3, ['status:qa'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'waiting', issue(2), issue(3))] } },
    });
    const res = world.run(['go', '2']);
    assert.strictEqual(res.code, 0, `exit 0 (${said(res)})`);
    assert.deepStrictEqual(outLines(res), ['batch 2 b: building'], said(res));
    assert.deepStrictEqual(world.plan().batches[1], batchOf('b', 'building', issue(2), issue(3)), 'batch 2');
  });

  test('building batch 1 holding a late member at status:inbox: go 1 exits 0 saying it changes nothing, with no refusal line', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(2, ['status:inbox'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1), issue(2))] } },
    });
    const res = world.run(['go', '1']);
    assert.strictEqual(res.code, 0, `exit 0 (${said(res)})`);
    assert.ok(`${res.out}${res.err}`.includes('batch 1 a is building, so the go changes nothing'), said(res));
    assert.ok(!res.err.includes('is at status:inbox'), `no refusal line (${said(res)})`);
    assert.ok(!res.err.includes('was not started'), `no closing line (${said(res)})`);
  });

  test('a plan of four batches, batch 2 holding app#2 at status:inbox: go 2 9 says only there is no batch 9; the plan holds 4', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [1, 2, 3, 4].map((n) => ghIssue(n, [n === 2 ? 'status:inbox' : 'status:specced'])) },
      plans: { app: { batches: [1, 2, 3, 4].map((n) => batchOf(`app#${n}`, 'waiting', issue(n))) } },
    });
    const res = world.run(['go', '2', '9']);
    assert.notStrictEqual(res.code, 0, `refused (${said(res)})`);
    const lines = res.err.trim().split('\n');
    assert.strictEqual(lines.length, 1, `one line (${said(res)})`);
    assert.ok(lines[0].includes('there is no batch 9; the plan holds 4'), said(res));
  });
});
