// Tests for `workkit batch go <n>...`: the owner's go sets each named waiting
// batch to building; one already building or complete is said and passed over; a
// number the session's list lacks writes nothing; a named waiting batch holding an issue at
// status:inbox, or one GitHub could not read, is refused alone, exit 1, while the
// other named batches start; a started batch goes ahead of every waiting one. What a number
// means once the plan has changed: ./list.test.js. A started batch uses up the owner's yes held for it in the
// session's marks pass. Each case runs the verb whole against the fake GitHub in ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { grantLines } = require('../../lib/ship-pass');
const {
  mkBatchWorld, shownWorld, ghIssue, issue, batchOf, UNLISTED, idsOn, said, saysInOrder, outLines, UNREAD, APP, SESSION,
} = require('./helpers');

const notStarted = (name) => `${name} was not started: a go starts only batches whose every issue is specced`;
const inboxLine = (n, name) => `app#${n} in ${name} is at status:inbox: its Spec is not written yet`;

describe('workkit batch go', () => {
  test('batches 2 and 3 waiting: go 2 3 sets both building and prints one line for each', () => {
    const world = shownWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(2, ['status:specced']), ghIssue(3, ['status:specced'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'waiting', issue(2)), batchOf('c', 'waiting', issue(3))] } },
    });
    const res = world.run(['go', '2', '3']);
    assert.strictEqual(res.code, 0, `go exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'building', issue(2)), batchOf('c', 'building', issue(3))] });
    assert.deepStrictEqual(outLines(res), ['b: building', 'c: building']);
  });

  test('complete a and waiting b, c, d: go 4 3 in one call starts d and c, b waiting behind them', () => {
    const world = shownWorld({
      issues: { [APP]: [ghIssue(1, ['status:qa']), ...[2, 3, 4].map((n) => ghIssue(n, ['status:specced']))] },
      plans: { app: { batches: [batchOf('a', 'complete', issue(1)), batchOf('b', 'waiting', issue(2)), batchOf('c', 'waiting', issue(3)), batchOf('d', 'waiting', issue(4))] } },
    });
    const res = world.run(['go', '4', '3']);
    assert.strictEqual(res.code, 0, `go exits 0 (${said(res)})`);
    assert.deepStrictEqual(outLines(res).sort(), ['c: building', 'd: building']);
    assert.deepStrictEqual(world.plan(), {
      batches: [batchOf('a', 'complete', issue(1)), batchOf('c', 'building', issue(3)), batchOf('d', 'building', issue(4)), batchOf('b', 'waiting', issue(2))],
    });
  });

  test('a file put back out of order after its show, waiting a ahead of building b: go 2 starts a, the batch shown as 2, and writes b, a', () => {
    const plan = idsOn({ batches: [batchOf('a', 'waiting', issue(1)), batchOf('b', 'building', issue(2))] });
    const world = shownWorld({ issues: { [APP]: [ghIssue(1, ['status:specced']), ghIssue(2, ['status:specced'])] }, plans: { app: plan } });
    world.writePlan(plan);
    const res = world.run(['go', '2']);
    assert.strictEqual(res.code, 0, `go exits 0 (${said(res)})`);
    assert.deepStrictEqual(outLines(res), ['a: building'], said(res));
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('b', 'building', issue(2)), batchOf('a', 'building', issue(1))] });
  });

  test('batch 1 complete and batch 2 building: go 1 2 leaves the plan\'s text the same, says one line for each, and exits 0', () => {
    const world = shownWorld({
      issues: { [APP]: [ghIssue(1, ['status:qa']), ghIssue(2, ['status:building'])] },
      plans: { app: { batches: [batchOf('a', 'complete', issue(1)), batchOf('b', 'building', issue(2))] } },
    });
    const before = world.planText();
    const res = world.run(['go', '1', '2']);
    assert.strictEqual(res.code, 0, `go exits 0 (${said(res)})`);
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
    assert.deepStrictEqual(res.err.trim().split('\n').map((l) => l.trim()), ['batch: a is complete, so the go changes nothing', 'batch: b is building, so the go changes nothing'], said(res));
  });

  test('a list of four batches, the first since shipped: go 2 9 is refused for 9, batch 2 stays waiting, and the catch-up is not written either', () => {
    const world = shownWorld({
      issues: { [APP]: [1, 2, 3, 4].map((n) => ghIssue(n, ['status:specced'])) },
      plans: { app: { batches: [1, 2, 3, 4].map((n) => batchOf(`app#${n}`, 'waiting', issue(n))) } },
    });
    world.closeIssue(1);
    const before = world.planText();
    const res = world.run(['go', '2', '9']);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.ok(res.err.includes(`batch: ${UNLISTED(9)}`), said(res));
    assert.strictEqual(world.planText(), before, 'the plan file as it was, batch 1 still there');
  });

  test('batch 1 shipped since the plan was shown, waiting batches 2 and 3 all specced: go 3 starts the batch shown as 3, and the batch shown as 2 waits behind it', () => {
    const world = shownWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(2, ['status:specced']), ghIssue(3, ['status:specced'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'waiting', issue(2)), batchOf('c', 'waiting', issue(3))] } },
    });
    world.closeIssue(1);
    const res = world.run(['go', '3']);
    assert.strictEqual(res.code, 0, `go exits 0 (${said(res)})`);
    assert.deepStrictEqual(outLines(res), ['c: building'], said(res));
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('c', 'building', issue(3)), batchOf('b', 'waiting', issue(2))] });
  });

  test('batch 2 shipped since the plan was shown: go 2 says it is no longer in the plan, exits 0, and writes the caught-up plan', () => {
    const world = shownWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(2, ['status:specced']), ghIssue(3, ['status:specced'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'waiting', issue(2)), batchOf('c', 'waiting', issue(3))] } },
    });
    world.closeIssue(2);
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

describe('workkit batch go: the owner\'s yes held as a mark', () => {
  /** Batches a building and b, c waiting, shown to SESSION, whose marks pass holds `marks` of their ids; `left()` its marks and asks after a run. */
  const marked = (marks, labels = { 2: 'status:specced', 3: 'status:specced' }) => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(2, [labels[2]]), ghIssue(3, [labels[3]])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'waiting', issue(2)), batchOf('c', 'waiting', issue(3))] } },
    });
    world.show({ session: SESSION });
    const ids = world.ids();
    const file = path.join(world.workflowHome, 'markers', 'claude-marks-pass', SESSION);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, marks(ids).join('\n'));
    return { world, ids, left: () => grantLines(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null) };
  };
  const asked = (id) => `ask new 8.1 go ${id} 1 Go on this batch?`;

  test('case 54: go 2 uses up the go on batch 2 and clears its ask, batch 3\'s kept', () => {
    const { world, ids, left } = marked(([, b, c]) => [`go ${b}`, asked(b), `go ${c}`, 'pass acme/app#9']);
    const res = world.run(['go', '2'], { session: SESSION });
    assert.strictEqual(res.code, 0, `go exits 0 (${said(res)})`);
    assert.deepStrictEqual(left(), [`go ${ids[2]}`, 'pass acme/app#9']);
  });

  test('the go of a batch the plan no longer has is dropped with it', () => {
    const { world, ids, left } = marked(([, b, c]) => [`go ${b}`, `go ${c}`]);
    world.closeIssue(2);
    const res = world.run(['go', '3'], { session: SESSION });
    assert.strictEqual(res.code, 0, `go exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.ids(), [ids[0], ids[2]], 'batch b gone from the plan');
    assert.deepStrictEqual(left(), []);
  });

  test('a go that starts nothing, its batch not specced, keeps the mark', () => {
    const { world, ids, left } = marked(([, b]) => [`go ${b}`], { 2: 'status:inbox', 3: 'status:specced' });
    assert.strictEqual(world.run(['go', '2'], { session: SESSION }).code, 1, 'the go is refused');
    assert.deepStrictEqual(left(), [`go ${ids[1]}`]);
  });
});

describe('workkit batch go: a batch holding an issue not yet specced', () => {
  test('waiting batch 2 of app#2 at status:specced and app#3 at status:inbox: go 2 exits 1 naming app#3 then the closing line, starts nothing, and writes nothing', () => {
    const world = shownWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(2, ['status:specced']), ghIssue(3, ['status:inbox'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'waiting', issue(2), issue(3))] } },
    });
    const before = world.planText();
    const res = world.run(['go', '2']);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.strictEqual(saysInOrder(res.err, [inboxLine(3, 'b'), notStarted('b')]), true, `app#3's line, then the closing line (${said(res)})`);
    assert.ok(!res.err.includes('app#2'), `app#2 is not named (${said(res)})`);
    assert.deepStrictEqual(outLines(res), [], 'no building line');
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('waiting batch 2 all specced and waiting batch 3 holding app#3 at status:inbox: go 2 3 starts batch 2, refuses batch 3 naming app#3, and exits 1', () => {
    const world = shownWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(2, ['status:specced']), ghIssue(3, ['status:inbox'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'waiting', issue(2)), batchOf('c', 'waiting', issue(3))] } },
    });
    const res = world.run(['go', '2', '3']);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.strictEqual(saysInOrder(res.err, [inboxLine(3, 'c'), notStarted('c')]), true, `app#3's line, then c's closing line (${said(res)})`);
    assert.deepStrictEqual(outLines(res), ['b: building'], said(res));
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'building', issue(2)), batchOf('c', 'waiting', issue(3))] }, 'batch 2 building, batch 3 waiting');
  });

  test('complete a, waiting b holding app#2 at status:inbox, waiting c all specced: go 2 3 exits 1, starts c alone, writes a, c, b, and refuses b naming app#2', () => {
    const world = shownWorld({
      issues: { [APP]: [ghIssue(1, ['status:qa']), ghIssue(2, ['status:inbox']), ghIssue(3, ['status:specced'])] },
      plans: { app: { batches: [batchOf('a', 'complete', issue(1)), batchOf('b', 'waiting', issue(2)), batchOf('c', 'waiting', issue(3))] } },
    });
    const res = world.run(['go', '2', '3']);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.deepStrictEqual(outLines(res), ['c: building'], said(res));
    assert.strictEqual(saysInOrder(res.err, [inboxLine(2, 'b'), notStarted('b')]), true, `app#2's line, then b's closing line (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('a', 'complete', issue(1)), batchOf('c', 'building', issue(3)), batchOf('b', 'waiting', issue(2))] });
  });

  test('waiting batch 2 holding app#5 then app#4, both at status:inbox: go 2 names both, one line each, in the batch\'s order', () => {
    const world = shownWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(4, ['status:inbox']), ghIssue(5, ['status:inbox'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'waiting', issue(5), issue(4))] } },
    });
    const res = world.run(['go', '2']);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    const named = res.err.split('\n').map((l) => l.trim()).filter((l) => l.includes('is at status:inbox'));
    assert.deepStrictEqual(named, [5, 4].map((n) => `batch: ${inboxLine(n, 'b')}`), said(res));
  });

  test('waiting batch 2 holding app#2, which GitHub does not answer for: go 2 exits 1 with the catch-up\'s unread line and the could-not-be-read line, and writes nothing', () => {
    const world = shownWorld({
      issues: { [APP]: [ghIssue(1, ['status:building'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'waiting', issue(2))] } },
    });
    const before = world.planText();
    const res = world.run(['go', '2']);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.ok(res.err.includes(UNREAD('app#2')), said(res));
    assert.ok(saysInOrder(res.err, ['app#2 in b could not be read, so the go cannot tell it is specced']), said(res));
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('waiting batch 2 of issues at status:specced and status:qa: go 2 exits 0, says b: building, and b is building', () => {
    const world = shownWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(2, ['status:specced']), ghIssue(3, ['status:qa'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1)), batchOf('b', 'waiting', issue(2), issue(3))] } },
    });
    const res = world.run(['go', '2']);
    assert.strictEqual(res.code, 0, `exit 0 (${said(res)})`);
    assert.deepStrictEqual(outLines(res), ['b: building'], said(res));
    assert.deepStrictEqual(world.plan().batches[1], batchOf('b', 'building', issue(2), issue(3)), 'batch 2');
  });

  test('building batch 1 holding a late member at status:inbox: go 1 exits 0 saying it changes nothing, with no refusal line', () => {
    const world = shownWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(2, ['status:inbox'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1), issue(2))] } },
    });
    const res = world.run(['go', '1']);
    assert.strictEqual(res.code, 0, `exit 0 (${said(res)})`);
    assert.strictEqual(res.err.trim(), 'batch: a is building, so the go changes nothing', said(res));
  });

  test('a list of four batches, batch 2 holding app#2 at status:inbox: go 2 9 says only that the list has no batch 9', () => {
    const world = shownWorld({
      issues: { [APP]: [1, 2, 3, 4].map((n) => ghIssue(n, [n === 2 ? 'status:inbox' : 'status:specced'])) },
      plans: { app: { batches: [1, 2, 3, 4].map((n) => batchOf(`app#${n}`, 'waiting', issue(n))) } },
    });
    const res = world.run(['go', '2', '9']);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.strictEqual(res.err.trim(), `batch: ${UNLISTED(9)}`, said(res));
  });
});
